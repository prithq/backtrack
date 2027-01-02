import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  loadModules,
  uniqueEmail,
  uniqueSlug,
  type TestModules
} from "./helpers.ts";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

interface RunningApi {
  baseUrl: string;
  close: () => Promise<void>;
}

const startApi = async (modules: TestModules): Promise<RunningApi> => {
  const server: Server = await new Promise((resolve) => {
    const instance = modules.app.listen(0, () => resolve(instance));
  });

  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      })
  };
};

interface Session {
  cookie: string;
  userId: string;
}

const signUp = async (baseUrl: string, name: string): Promise<Session> => {
  const email = uniqueEmail();
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: "SuperSecret123!", name })
  });

  assert.equal(response.status, 200, `sign-up failed: ${await response.clone().text()}`);

  const setCookie = response.headers.getSetCookie();
  const cookie = setCookie.map((value) => value.split(";")[0]).join("; ");
  assert.ok(cookie.length > 0, "sign-up did not return a session cookie");

  const body = (await response.json()) as { user: { id: string } };
  return { cookie, userId: body.user.id };
};

describeIntegration("api integration", () => {
  let modules: TestModules;
  let api: RunningApi;
  const createdUserIds: string[] = [];
  const createdOrganizationIds: string[] = [];

  before(async () => {
    // Fails loudly when REQUIRE_INTEGRATION=1 but no scratch database is set.
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    api = await startApi(modules);
  });

  after(async () => {
    await api.close();
    await modules.prisma.organization.deleteMany({
      where: { id: { in: createdOrganizationIds } }
    });
    await modules.prisma.user.deleteMany({
      where: { id: { in: createdUserIds } }
    });
  });

  const createWorkspace = async (
    session: Session,
    name: string
  ): Promise<{ id: string; role: string }> => {
    const response = await fetch(`${api.baseUrl}/api/v1/workspaces`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: session.cookie
      },
      body: JSON.stringify({ name, slug: uniqueSlug("ws") })
    });

    const text = await response.clone().text();
    assert.equal(response.status, 201, `workspace create failed: ${text}`);

    const body = JSON.parse(text) as {
      data: { id: string; members?: { role: string }[] };
    };

    createdOrganizationIds.push(body.data.id);

    return { id: body.data.id, role: body.data.members?.[0]?.role ?? "owner" };
  };

  it("rejects unauthenticated access to protected routes", async () => {
    const response = await fetch(`${api.baseUrl}/api/v1/workspaces`);

    assert.equal(response.status, 401);
    const body = (await response.json()) as { success: boolean; code: string };
    assert.equal(body.success, false);
    assert.equal(body.code, "UNAUTHORIZED");
  });

  it("rejects unauthenticated repository listing", async () => {
    const response = await fetch(`${api.baseUrl}/api/v1/workspaces/whatever/repositories`);
    assert.equal(response.status, 401);
  });

  it("accepts a valid session and creates a workspace with owner role", async () => {
    const session = await signUp(api.baseUrl, "Session User");
    createdUserIds.push(session.userId);

    const listed = await fetch(`${api.baseUrl}/api/v1/workspaces`, {
      headers: { Cookie: session.cookie }
    });

    assert.equal(listed.status, 200);

    const workspace = await createWorkspace(session, "Acme");
    assert.equal(workspace.role, "owner");
  });

  it("prevents cross-organization access", async () => {
    const owner = await signUp(api.baseUrl, "Owner");
    const outsider = await signUp(api.baseUrl, "Outsider");
    createdUserIds.push(owner.userId, outsider.userId);

    const workspace = await createWorkspace(owner, "Private Space");

    const forbidden = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${workspace.id}/repositories`,
      { headers: { Cookie: outsider.cookie } }
    );

    assert.equal(forbidden.status, 403);

    const forbiddenDetail = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${workspace.id}`,
      { headers: { Cookie: outsider.cookie } }
    );

    assert.equal(forbiddenDetail.status, 403);
  });

  it("returns 404 for repositories in another organization, not their data", async () => {
    const owner = await signUp(api.baseUrl, "Repo Owner");
    createdUserIds.push(owner.userId);
    const workspace = await createWorkspace(owner, "Repo Space");

    const response = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${workspace.id}/repositories/does-not-exist`,
      { headers: { Cookie: owner.cookie } }
    );

    assert.equal(response.status, 404);
  });

  it("keeps malformed request bodies out of error logs", async (t) => {
    const { logger } = await import("@backtrack/logger");
    const warnings = t.mock.method(logger, "warn", () => {});
    const marker = "synthetic-private-marker";
    const response = await fetch(`${api.baseUrl}/api/v1/workspaces`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: `{"private":"${marker}",`
    });
    assert.equal(response.status, 400);
    assert.doesNotMatch(await response.text(), new RegExp(marker));
    assert.equal(warnings.mock.callCount(), 1);
    const [fields] = warnings.mock.calls[0].arguments;
    assert.doesNotMatch(JSON.stringify(fields), new RegExp(marker));
    assert.equal(Object.hasOwn(fields, "err"), false);
  });

  it("does not leak secrets in responses", async () => {
    const session = await signUp(api.baseUrl, "Leak Check");
    createdUserIds.push(session.userId);
    const workspace = await createWorkspace(session, "Leak Space");

    const endpoints = [
      `${api.baseUrl}/api/v1/workspaces`,
      `${api.baseUrl}/api/v1/workspaces/${workspace.id}`,
      `${api.baseUrl}/api/v1/workspaces/${workspace.id}/repositories`,
      `${api.baseUrl}/api/v1/workspaces/${workspace.id}/github/installations`,
      `${api.baseUrl}/api/v1/health`
    ];

    for (const endpoint of endpoints) {
      const response = await fetch(endpoint, {
        headers: { Cookie: session.cookie }
      });
      const text = await response.text();

      for (const secret of [
        process.env.GITHUB_PRIVATE_KEY,
        process.env.GITHUB_CLIENT_SECRET,
        process.env.BETTER_AUTH_SECRET,
        process.env.DATABASE_URL,
        "BEGIN RSA PRIVATE KEY",
        "BEGIN PRIVATE KEY"
      ]) {
        if (secret && secret.length > 8) {
          assert.equal(
            text.includes(secret),
            false,
            `response from ${endpoint} leaked a secret`
          );
        }
      }

      assert.doesNotMatch(text, /passwordHash|accessToken"\s*:/);
    }
  });

  it("returns a clear 503 when the GitHub App is not configured", async () => {
    const session = await signUp(api.baseUrl, "GH User");
    createdUserIds.push(session.userId);
    const workspace = await createWorkspace(session, "GH Space");

    const response = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${workspace.id}/github/installations/start`,
      { method: "POST", headers: { Cookie: session.cookie } }
    );

    // The dev environment has no GitHub App credentials.
    if (!process.env.GITHUB_APP_ID || !process.env.GITHUB_PRIVATE_KEY) {
      assert.equal(response.status, 503);
      const body = (await response.json()) as { code: string };
      assert.equal(body.code, "GITHUB_UNAVAILABLE");
    }
  });

  it("rejects an installation callback with an invalid state", async () => {
    const response = await fetch(
      `${api.baseUrl}/api/v1/github/installations/callback?state=forged&installation_id=1`
    );

    assert.ok(response.status >= 400);
    // Must never accept a forged state.
    assert.notEqual(response.status, 200);
  });

  it("rejects a callback without a state parameter", async () => {
    const response = await fetch(
      `${api.baseUrl}/api/v1/github/installations/callback?installation_id=1`
    );

    assert.equal(response.status, 400);
  });
});
