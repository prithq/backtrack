import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";

import type * as GitHubModule from "@backtrack/github";

import {
  assertIntegrationPrerequisites,
  createFixture,
  destroyFixture,
  integrationGate,
  loadModules,
  uniqueEmail,
  uniqueId,
  type Fixture,
  type TestModules
} from "./helpers.js";

/**
 * The callback path calls `requireGitHubApp()` before linking. Tests provide a
 * throwaway RSA key and never sign a request: the installation lookup is
 * injected below. The key must exist before `app.ts` is first imported.
 */
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2_048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" }
});

process.env.GITHUB_APP_CLIENT_ID = "synthetic-client";
process.env.GITHUB_APP_CLIENT_SECRET = uniqueId("synthetic");
process.env.GITHUB_APP_ID = "123456";
process.env.GITHUB_APP_SLUG = "backtrack-test-app";
process.env.GITHUB_PRIVATE_KEY = privateKey;

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

let github: typeof GitHubModule;

const loadGithub = async (): Promise<typeof GitHubModule> => {
  github ??= await import("@backtrack/github");
  return github;
};

describeIntegration("installation callback reconnect", () => {
  let modules: TestModules;
  let fixture: Fixture;

  before(async () => {
    await assertIntegrationPrerequisites();
    github = await loadGithub();
    modules = await loadModules();
  });

  beforeEach(async () => {
    fixture = await createFixture(modules.prisma, { active: true });
  });

  afterEach(async () => { await destroyFixture(modules.prisma, fixture); });

  after(async () => {
    await modules.prisma.$disconnect();
  });

  async function actor(userId = fixture.userId) {
    const sessionId = uniqueId("session");
    await modules.prisma.session.create({ data: {
      id: sessionId, userId, token: uniqueId("test"), expiresAt: new Date(Date.now() + 600000)
    } });
    await modules.prisma.account.create({ data: {
      id: uniqueId("account"), userId, accountId: "2", providerId: "github"
    } });
    return { authContext: { user: { id: userId }, sessionId } } as import("express").Request;
  }

  function authority(id = Number(fixture.githubInstallationId)) {
    const user = { id: 2, login: "owner" };
    const account = { id: 1, login: "fixture-org" };
    const installation = { id, app_id: 123456, target_type: "Organization",
      account, suspended_at: null, permissions: { members: "read" } };
    return {
      user: async () => user, installation: async () => installation,
      accessible: async () => installation,
      membership: async () => ({ user, organization: account, state: "active", role: "admin" })
    };
  }

  async function start(request: import("express").Request, id: string | undefined = fixture.installationId) {
    const { createInstallationStart } = await import("../src/github/installations.js");
    const result = await createInstallationStart(request, fixture.organizationId, id);
    return new URL(result.installUrl).searchParams.get("state")!;
  }

  async function reconnect(userId: string) {
    const request = await actor(userId);
    const { completeInstallationCallback } = await import("../src/github/installations.js");
    return completeInstallationCallback(request, await start(request), "synthetic", async () => authority());
  }

  const issuePayload = () => ({
    action: "opened",
    issue: {
      id: Number(fixture.githubRepositoryId) + 1,
      number: 1,
      title: "Reconnect test issue",
      state: "open",
      user: { id: 990_001, login: "reconnect-user", type: "User" },
      labels: [],
      assignees: [],
      comments: 0,
      html_url: "https://github.com/fixture-org/fixture-repo/issues/1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
      closed_at: null
    },
    repository: {
      id: Number(fixture.githubRepositoryId),
      name: "fixture-repo",
      full_name: "fixture-org/fixture-repo",
      owner: { login: "fixture-org" }
    },
    installation: { id: Number(fixture.githubInstallationId) }
  });

  for (const zone of ["UTC", "Asia/Kolkata", "America/New_York"]) {
    it("checks session expiry strictly in UTC with PostgreSQL set to " + zone, async () => {
      const { sessionIsCurrent } = await import("../src/github/installations.js");
      await actor();
      await modules.prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('TimeZone', ${zone}, true)`;
        // Transaction time stays fixed across both statements, including equality.
        for (const seconds of [-60, 0, 60]) {
          await tx.$executeRaw`UPDATE session SET "expiresAt" =
            date_trunc('milliseconds', CURRENT_TIMESTAMP AT TIME ZONE 'UTC') +
            ${seconds} * INTERVAL '1 second' WHERE "userId" = ${fixture.userId}`;
          const rows = await tx.$queryRaw<{ valid: boolean }[]>`
            SELECT ${sessionIsCurrent} AS valid FROM session s WHERE s."userId" = ${fixture.userId}`;
          assert.deepEqual(rows, [{ valid: seconds > 0 }]);
        }
      });
    });
  }

  it("clears deletedAt, restores repositories and accepts webhooks after reconnect", async () => {
    // Simulate the GitHub App being removed, which soft-removes the installation
    // and its repositories.
    await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: {
        action: "deleted",
        installation: { id: Number(fixture.githubInstallationId) },
        repositories: []
      }
    });

    // While the tombstone is set, every repository webhook is ignored.
    await assert.rejects(
      () =>
        github.applyWebhookDelivery({
          client: modules.prisma,
          eventName: "issues",
          action: "opened",
          payload: issuePayload()
        }),
      (error: unknown) => {
        assert.equal((error as { name?: string }).name, "IgnorableDelivery");
        return true;
      }
    );

    const connected = await reconnect(fixture.userId);

    assert.equal(connected.status, "ACTIVE");

    const installation = await modules.prisma.gitHubInstallation.findUnique({
      where: { id: fixture.installationId }
    });
    assert.equal(installation?.status, "ACTIVE");
    assert.equal(installation?.deletedAt, null);

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });
    assert.equal(repository?.availability, "AVAILABLE");
    assert.equal(repository?.removedAt, null);
    assert.equal(repository?.isActive, true, "prior opt-in must be restored");
    assert.equal(repository?.wasActiveBeforeRemoval, false);

    // The same delivery that was ignored before the reconnect now applies.
    const outcome = await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload: issuePayload()
    });

    assert.equal(outcome.outcome, "processed");

    await destroyFixture(modules.prisma, fixture);
  });

  it("allows reconnecting through a different authorized owner of the same workspace", async () => {
    const secondUserId = uniqueId("user");
    await modules.prisma.user.create({
      data: {
        id: secondUserId,
        name: "Second Owner",
        email: uniqueEmail()
      }
    });
    await modules.prisma.member.create({
      data: {
        id: uniqueId("member"),
        organizationId: fixture.organizationId,
        userId: secondUserId,
        role: "owner",
        createdAt: new Date()
      }
    });

    await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: {
        action: "deleted",
        installation: { id: Number(fixture.githubInstallationId) },
        repositories: []
      }
    });

    const connected = await reconnect(secondUserId);

    assert.equal(connected.status, "ACTIVE");

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });
    assert.equal(repository?.isActive, true);

    await destroyFixture(modules.prisma, fixture);
    await modules.prisma.user.deleteMany({ where: { id: secondUserId } });
  });

  it("does not restore repositories the user removed from an active installation", async () => {
    // A browser reconnect is not a reinstall. If the installation itself was
    // never removed or suspended, individually removed repositories must stay
    // removed; otherwise a reconnect silently re-enables analysis on them.
    const removed = await github.applyInstallationRepositoriesEvent(
      modules.prisma,
      {
        action: "removed",
        payload: {
          action: "removed",
          installation: { id: Number(fixture.githubInstallationId) },
          repositories_added: [],
          repositories_removed: [
            {
              id: Number(fixture.githubRepositoryId),
              name: "fixture-repo",
              full_name: "fixture-org/fixture-repo",
              owner: { login: "fixture-org" }
            }
          ]
        }
      }
    );

    assert.equal(removed.outcome, "processed");

    await reconnect(fixture.userId);

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });

    assert.equal(repository?.availability, "REMOVED");
    assert.equal(repository?.isActive, false);
    assert.equal(repository?.wasActiveBeforeRemoval, true);

    await destroyFixture(modules.prisma, fixture);
  });

  async function newLink(request: import("express").Request, id: number) {
    const { createInstallationStart, beginInstallationAuthorization } = await import("../src/github/installations.js");
    const setup = await createInstallationStart(request, fixture.organizationId);
    const token = new URL(setup.installUrl).searchParams.get("state")!;
    const auth = await beginInstallationAuthorization(request, token, id);
    const url = new URL(auth.installUrl);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.ok(url.searchParams.get("code_challenge"));
    assert.ok(!url.searchParams.has("client_secret"));
    await assert.rejects(beginInstallationAuthorization(request, token, id), /expired/);
    return url.searchParams.get("state")!;
  }

  it("keeps an unproven historical link hidden until verified and pins the account ID", async () => {
    const request = await actor();
    const db = modules.prisma;
    const where = { id: fixture.installationId };
    const { completeInstallationCallback, disconnectInstallation } = await import("../src/github/installations.js");
    const { listRepositories } = await import("../src/github/repositories.js");
    await db.gitHubInstallation.update({ where, data: {
      verifiedAt: null, verifiedByUserId: null, verifiedGithubUserId: null, verifiedAccountId: null
    } });
    const visible = () => listRepositories(request, fixture.organizationId);
    assert.deepEqual(await visible(), []);
    const denied = await start(request);
    await assert.rejects(completeInstallationCallback(request, denied, "code", async () => {
      throw new Error("upstream");
    }), /unavailable/);
    assert.deepEqual(await visible(), []);
    await completeInstallationCallback(request, await start(request), "code", async () => authority());
    assert.equal((await visible())[0].id, fixture.repositoryId);
    const row = await db.gitHubInstallation.findUniqueOrThrow({ where });
    assert.equal(row.verifiedAccountId, 1n);
    assert.equal(row.verifiedGithubUserId, 2n);
    assert.equal(row.verifiedByUserId, fixture.userId);
    await disconnectInstallation(request, fixture.organizationId, fixture.installationId);
    assert.deepEqual(await visible(), []);
    const changed = authority();
    (await changed.installation()).account.id = 7;
    await assert.rejects(completeInstallationCallback(request, await start(request), "code", async () => changed), /cannot be associated/);
    assert.deepEqual(await visible(), []);
    assert.equal((await db.gitHubInstallation.findUniqueOrThrow({ where })).verifiedAt, null);
  });

  it("rejects a reconnect invalidated by a concurrent disconnect", async () => {
    const request = await actor();
    const { completeInstallationCallback, disconnectInstallation } = await import("../src/github/installations.js");
    await assert.rejects(completeInstallationCallback(request, await start(request), "code", async () => {
      await disconnectInstallation(request, fixture.organizationId, fixture.installationId);
      return authority();
    }), /changed/);
    const row = await modules.prisma.gitHubInstallation.findUniqueOrThrow({ where: { id: fixture.installationId } });
    assert.equal(row.verifiedAt, null);
    assert.equal(row.status, "DELETED");
  });

  it("associates a new personal installation only with its GitHub owner", async () => {
    const request = await actor();
    const id = Number(fixture.githubInstallationId) + 111;
    const { completeInstallationCallback } = await import("../src/github/installations.js");
    const client = authority(id);
    const personal = { ...await client.installation(), target_type: "User", account: await client.user() };
    const connect = async () => ({ ...client, installation: async () => personal, accessible: async () => personal });
    const linked = await completeInstallationCallback(request, await newLink(request, id), "code", connect);
    assert.equal(linked.verified, true);
    assert.equal(linked.organizationId, fixture.organizationId);
    assert.equal(linked.accountType, "USER");
    assert.equal(linked.githubInstallationId, String(id));
  });

  for (const reason of ["different app", "different identity", "inaccessible", "personal mismatch",
    "substituted installation", "different organization", "pending owner", "ordinary member",
    "network", "expired credential", "revoked credential", "suspended"] as const) {
    it("rejects " + reason + " without a partial association", async () => {
      const request = await actor();
      const id = Number(fixture.githubInstallationId) + 222;
      const { completeInstallationCallback } = await import("../src/github/installations.js");
      const token = await newLink(request, id);
      const client = authority(id);
      const target = await client.installation();
      const member = await client.membership();
      if (reason === "different app") target.app_id++;
      if (reason === "substituted installation") target.id++;
      if (reason === "personal mismatch") target.target_type = "User";
      if (reason === "ordinary member") member.role = "member";
      if (reason === "pending owner") member.state = "pending";
      if (reason === "different organization") member.organization = { id: 33, login: "other" };
      const connect = async () => {
        if (reason === "network" || reason.endsWith("credential")) {
          throw Object.assign(new Error("synthetic-sensitive-error"), {
            status: reason === "network" ? 502 : reason === "expired credential" ? 401 : 403
          });
        }
        return {
          ...client,
          user: reason === "different identity" ? async () => ({ id: 3, login: "owner" }) : client.user,
          membership: async () => member,
          installation: async () => reason === "suspended" ? { ...target, suspended_at: "today" } : target,
          accessible: async () => reason === "inaccessible" ? null : target
        };
      };
      await assert.rejects(completeInstallationCallback(request, token, "code", connect),
        reason === "network" ? /unavailable/ : /account owner/);
      await assert.rejects(completeInstallationCallback(request, token, "code", async () => client), /expired/);
      assert.equal(await modules.prisma.gitHubInstallation.count({ where: { githubInstallationId: BigInt(id) } }), 0);
      assert.equal(await modules.prisma.repository.count({ where: { organizationId: fixture.organizationId } }), 1);
      assert.equal(await modules.prisma.syncRun.count({ where: { organizationId: fixture.organizationId } }), 0);
    });
  }

  it("rejects unlinked accounts, session substitution and expired state", async () => {
    const request = await actor();
    const { completeInstallationCallback } = await import("../src/github/installations.js");
    const connect = async () => authority();
    const token = await start(request);
    await assert.rejects(completeInstallationCallback({
      authContext: { ...request.authContext, sessionId: "another-session" }
    } as import("express").Request, token, "code", connect), /expired/);
    const expired = await start(request);
    await modules.prisma.gitHubInstallationState.update({
      where: { tokenHash: modules.hashStateToken(expired) }, data: { expiresAt: new Date(0) }
    });
    await assert.rejects(completeInstallationCallback(request, expired, "code", connect), /expired/);
    await modules.prisma.account.deleteMany({ where: { userId: fixture.userId } });
    await assert.rejects(start(request), /linked GitHub/);
  });

  for (const operation of ["demotion", "revocation", "unlink", "second account", "logout"]) {
    it("rechecks ownership following " + operation + " during GitHub verification", async () => {
      const request = await actor();
      const { completeInstallationCallback } = await import("../src/github/installations.js");
      const { createPrismaClient } = await import("@backtrack/database");
      const other = createPrismaClient();
      const where = { userId: fixture.userId };
      const id = Number(fixture.githubInstallationId) + 23;
      try {
        await assert.rejects(completeInstallationCallback(request, await newLink(request, id), "code", async () => {
          if (operation === "demotion") await other.member.updateMany({ where, data: { role: "member" } });
          if (operation === "revocation") await other.member.deleteMany({ where });
          if (operation === "unlink") await other.account.deleteMany({ where });
          if (operation === "second account") await other.account.create({
            data: { ...where, id: uniqueId("account"), accountId: "3", providerId: "github" }
          });
          if (operation === "logout") await other.session.deleteMany({ where });
          return authority(id);
        }), /management access/);
        assert.equal(await other.gitHubInstallation.count({ where: { githubInstallationId: BigInt(id) } }), 0);
      } finally { await other.$disconnect(); }
    });
  }

  it("consumes a state once under concurrency and refuses subsequent replay", async () => {
    const request = await actor();
    const { completeInstallationCallback } = await import("../src/github/installations.js");
    const token = await start(request);
    let calls = 0;
    const finish = () => completeInstallationCallback(request, token, "code", async () => {
      calls++;
      return authority();
    });
    const results = await Promise.allSettled([finish(), finish()]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    await assert.rejects(finish(), /expired/);
    assert.equal(calls, 1);
  });

  it("prevents workspace substitution and serializes competing associations", async () => {
    const first = fixture;
    const second = await createFixture(modules.prisma);
    const { completeInstallationCallback, createInstallationStart } = await import("../src/github/installations.js");
    const id = Number(first.githubInstallationId) + 444;
    const a = await actor();
    const b = await actor(second.userId);
    try {
      await assert.rejects(createInstallationStart(a, second.organizationId), /workspace/);
      await assert.rejects(start(a, second.installationId), /invalid/);
      const tokenA = await newLink(a, id);
      fixture = second;
      const tokenB = await newLink(b, id);
      fixture = first;
      const barrier = Promise.withResolvers<void>();
      let arrivals = 0;
      const connect = async () => {
        if (++arrivals === 2) barrier.resolve();
        await barrier.promise;
        return authority(id);
      };
      const results = await Promise.allSettled([
        completeInstallationCallback(a, tokenA, "code", connect),
        completeInstallationCallback(b, tokenB, "code", connect)
      ]);
      assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
      const linked = await modules.prisma.gitHubInstallation.findUniqueOrThrow({
        where: { githubInstallationId: BigInt(id) }
      });
      const other = linked.organizationId === first.organizationId ? b : a;
      if (other === b) fixture = second;
      await assert.rejects(completeInstallationCallback(other, await newLink(other, id), "code", async () => authority(id)), /cannot be associated/);
      assert.equal((await modules.prisma.gitHubInstallation.findUniqueOrThrow({ where: { id: linked.id } })).organizationId, linked.organizationId);
    } finally {
      fixture = first;
      await destroyFixture(modules.prisma, second);
    }
  });
});
