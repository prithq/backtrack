import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  loadModules,
  verifiedInstallation,
  uniqueEmail,
  uniqueId,
  uniqueSlug,
  type TestModules
} from "./helpers.js";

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

const signUp = async (baseUrl: string) => {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uniqueEmail(),
      password: "SuperSecret123!",
      name: "View Tester"
    })
  });
  assert.equal(response.status, 200, await response.clone().text());
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const body = (await response.json()) as { user: { id: string } };
  return { cookie, userId: body.user.id };
};

describeIntegration("saved views api", () => {
  let modules: TestModules;
  let api: RunningApi;
  let owner: Awaited<ReturnType<typeof signUp>>;
  let member: Awaited<ReturnType<typeof signUp>>;
  let outsider: Awaited<ReturnType<typeof signUp>>;
  let organizationId: string;
  let repositoryId: string;
  let otherRepositoryId: string;
  let personalViewId: string;
  let sharedViewId: string;

  const base = () => `/api/v1/workspaces/${organizationId}/saved-views`;

  const request = (
    path: string,
    session: { cookie: string },
    init: RequestInit = {}
  ) =>
    fetch(`${api.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Cookie: session.cookie,
        ...init.headers
      }
    });

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    api = await startApi(modules);
    owner = await signUp(api.baseUrl);
    member = await signUp(api.baseUrl);
    outsider = await signUp(api.baseUrl);

    const workspace = await request("/api/v1/workspaces", owner, {
      method: "POST",
      body: JSON.stringify({ name: "Views", slug: uniqueSlug("views") })
    });
    organizationId = ((await workspace.json()) as { data: { id: string } }).data.id;

    await modules.prisma.member.create({
      data: {
        id: uniqueId("member"),
        organizationId,
        userId: member.userId,
        role: "member",
        createdAt: new Date()
      }
    });

    const installation = await modules.prisma.gitHubInstallation.create({
      data: {
        githubInstallationId: BigInt(Date.now() * 1_000),
        organizationId,
        accountLogin: "views-org",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(owner.userId)
      }
    });

    repositoryId = (
      await modules.prisma.repository.create({
        data: {
          githubRepositoryId: BigInt(Date.now() * 1_000 + 1),
          installationId: installation.id,
          organizationId,
          name: "views-repo",
          fullName: "views-org/views-repo",
          ownerLogin: "views-org",
          defaultBranch: "main",
          htmlUrl: "https://github.com/views-org/views-repo",
          isActive: true
        }
      })
    ).id;

    otherRepositoryId = (
      await modules.prisma.repository.create({
        data: {
          githubRepositoryId: BigInt(Date.now() * 1_000 + 2),
          installationId: installation.id,
          organizationId,
          name: "other-repo",
          fullName: "views-org/other-repo",
          ownerLogin: "views-org",
          defaultBranch: "main",
          htmlUrl: "https://github.com/views-org/other-repo",
          isActive: true
        }
      })
    ).id;
  });

  after(async () => {
    await api.close();
    await modules.prisma.organization.deleteMany({ where: { id: organizationId } });
    await modules.prisma.user.deleteMany({
      where: { id: { in: [owner.userId, member.userId, outsider.userId] } }
    });
  });

  it("creates a personal view with persisted filters and sort", async () => {
    const response = await request(base(), owner, {
      method: "POST",
      body: JSON.stringify({
        name: "Critical issues",
        description: "Old unassigned work",
        surface: "issues",
        visibility: "personal",
        repositoryId,
        filters: {
          state: "open",
          label: "security",
          sort: "created_asc",
          repositoryIds: [repositoryId]
        },
        makeDefault: true
      })
    });

    assert.equal(response.status, 201, await response.clone().text());
    const body = (await response.json()) as {
      data: {
        id: string;
        visibility: string;
        repository: { id: string };
        filters: { state: string; sort: string };
        isDefault: boolean;
      };
    };
    personalViewId = body.data.id;
    assert.equal(body.data.visibility, "personal");
    assert.equal(body.data.repository.id, repositoryId);
    assert.equal(body.data.filters.state, "open");
    assert.equal(body.data.filters.sort, "created_asc");
    assert.equal(body.data.isDefault, true);
  });

  it("hides personal views from other members and outsiders", async () => {
    const memberList = await request(`${base()}?surface=issues`, member);
    assert.equal(memberList.status, 200);
    const memberBody = (await memberList.json()) as { data: { items: unknown[] } };
    assert.equal(memberBody.data.items.length, 0);

    const outsiderList = await request(`${base()}?surface=issues`, outsider);
    assert.equal(outsiderList.status, 403);
  });

  it("shares only workspace views and lets every member read them", async () => {
    const response = await request(base(), owner, {
      method: "POST",
      body: JSON.stringify({
        name: "Awaiting review",
        surface: "pull_requests",
        visibility: "workspace",
        filters: { state: "open", draft: "false", sort: "updated_desc" }
      })
    });
    assert.equal(response.status, 201, await response.clone().text());
    sharedViewId = ((await response.json()) as { data: { id: string } }).data.id;

    const memberList = await request(`${base()}?surface=pull_requests`, member);
    const memberBody = (await memberList.json()) as {
      data: { items: { id: string; visibility: string }[] };
    };
    assert.equal(memberBody.data.items.length, 1);
    assert.equal(memberBody.data.items[0]!.id, sharedViewId);
    assert.equal(memberBody.data.items[0]!.visibility, "workspace");
  });

  it("prevents a member from editing another member's personal view", async () => {
    const response = await request(`${base()}/${personalViewId}`, member, {
      method: "PATCH",
      body: JSON.stringify({
        surface: "issues",
        name: "Hijacked"
      })
    });
    assert.equal(response.status, 404);
  });

  it("lets a member edit a shared view only if they own it; owner can manage", async () => {
    // The member is not the owner, so a shared view is read-only to them.
    const memberEdit = await request(`${base()}/${sharedViewId}`, member, {
      method: "PATCH",
      body: JSON.stringify({ surface: "pull_requests", name: "Renamed by member" })
    });
    assert.equal(memberEdit.status, 403);

    const ownerEdit = await request(`${base()}/${sharedViewId}`, owner, {
      method: "PATCH",
      body: JSON.stringify({
        surface: "pull_requests",
        name: "Review queue",
        visibility: "workspace"
      })
    });
    assert.equal(ownerEdit.status, 200);
    const body = (await ownerEdit.json()) as { data: { name: string } };
    assert.equal(body.data.name, "Review queue");
  });

  it("duplicates an accessible view as a personal copy", async () => {
    const response = await request(`${base()}/${sharedViewId}/duplicate`, member, {
      method: "POST"
    });
    assert.equal(response.status, 201, await response.clone().text());
    const body = (await response.json()) as {
      data: { name: string; visibility: string; owner: { id: string } };
    };
    assert.match(body.data.name, /^Copy of /);
    assert.equal(body.data.visibility, "personal");
    assert.equal(body.data.owner.id, member.userId);
  });

  it("sets and clears a default view for the calling member only", async () => {
    const set = await request(`${base()}/${sharedViewId}/default`, member, {
      method: "PUT"
    });
    assert.equal(set.status, 200);

    const memberList = await request(`${base()}?surface=pull_requests`, member);
    const memberBody = (await memberList.json()) as {
      data: { defaultViewId: string | null };
    };
    assert.equal(memberBody.data.defaultViewId, sharedViewId);

    const ownerList = await request(`${base()}?surface=pull_requests`, owner);
    const ownerBody = (await ownerList.json()) as {
      data: { defaultViewId: string | null };
    };
    assert.equal(ownerBody.data.defaultViewId, null);

    const clear = await request(`${base()}/${sharedViewId}/default`, member, {
      method: "DELETE"
    });
    assert.equal(clear.status, 204);
  });

  it("rejects repositories from another workspace and malformed filters", async () => {
    const badRepo = await request(base(), owner, {
      method: "POST",
      body: JSON.stringify({
        name: "Bad",
        surface: "issues",
        visibility: "personal",
        repositoryId: "does-not-exist",
        filters: { state: "open" }
      })
    });
    assert.equal(badRepo.status, 400);

    const badFilter = await request(base(), owner, {
      method: "POST",
      body: JSON.stringify({
        name: "Bad filter",
        surface: "issues",
        visibility: "personal",
        filters: { state: "open", unexpected: "field" }
      })
    });
    assert.equal(badFilter.status, 400);

    const crossRepo = await request(base(), owner, {
      method: "POST",
      body: JSON.stringify({
        name: "Cross repo",
        surface: "issues",
        visibility: "personal",
        filters: { repositoryIds: [otherRepositoryId, "missing"] }
      })
    });
    assert.equal(crossRepo.status, 400);
  });

  it("keeps a view readable when its repository becomes unavailable", async () => {
    const created = await request(base(), owner, {
      method: "POST",
      body: JSON.stringify({
        name: "Removed repo view",
        surface: "issues",
        visibility: "workspace",
        repositoryId: otherRepositoryId,
        filters: { state: "open" }
      })
    });
    assert.equal(created.status, 201, await created.clone().text());

    await modules.prisma.repository.update({
      where: { id: otherRepositoryId },
      data: { availability: "REMOVED", isActive: false }
    });

    const list = await request(`${base()}?surface=issues&repositoryId=${otherRepositoryId}`, owner);
    assert.equal(list.status, 200);
    const body = (await list.json()) as {
      data: { items: { name: string; repository: { id: string } | null }[] };
    };
    assert.equal(
      body.data.items.some(
        (item) => item.name === "Removed repo view" && item.repository?.id === otherRepositoryId
      ),
      true
    );
  });

  it("deletes owned views and cascades their default selection", async () => {
    const response = await request(`${base()}/${personalViewId}`, owner, {
      method: "DELETE"
    });
    assert.equal(response.status, 204);

    const list = await request(`${base()}?surface=issues`, owner);
    const body = (await list.json()) as {
      data: { items: { id: string }[]; defaultViewId: string | null };
    };
    assert.equal(body.data.items.some((item) => item.id === personalViewId), false);
    assert.notEqual(body.data.defaultViewId, personalViewId);
  });
});
