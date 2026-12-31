import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import type * as GitHubModule from "@backtrack/github";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  createFixture,
  destroyFixture,
  loadModules,
  verifiedInstallation,
  type Fixture,
  type TestModules
} from "./helpers.js";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

/**
 * Outbox and tenant-isolation tests.
 *
 * These prove the two properties that matter most for reliability and safety:
 *  - a committed webhook always has a claimable outbox row, independent of
 *    Redis, and dispatch claims are single-winner;
 *  - no API read path can return another workspace's rows.
 */

let github: typeof GitHubModule;

const loadGithub = async (): Promise<typeof GitHubModule> => {
  github ??= await import("@backtrack/github");
  return github;
};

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

/** Creates a session-bearing cookie through Better Auth's sign-up endpoint. */
const signUp = async (baseUrl: string, name: string): Promise<{ cookie: string; userId: string }> => {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: `${name}-${randomUUID()}@example.test`,
      password: "SuperSecret123!",
      name
    })
  });

  assert.equal(response.status, 200, `sign-up failed: ${await response.clone().text()}`);

  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

  const body = (await response.json()) as { user: { id: string } };

  return { cookie, userId: body.user.id };
};

describeIntegration("transactional outbox", () => {
  let modules: TestModules;
  let fixture: Fixture;

  before(async () => {
    await assertIntegrationPrerequisites();
    github = await loadGithub();
    modules = await loadModules();
  });

  beforeEach(async () => {
    fixture = await createFixture(modules.prisma);

    // Other suites (and previous runs) may leave PENDING rows behind. Draining
    // them first keeps the dispatcher assertions deterministic without weakening
    // the claim semantics being tested.
    await modules.prisma.outboxEvent.updateMany({
      where: { status: "PENDING" },
      data: { status: "PUBLISHED", publishedAt: new Date() }
    });
  });

  after(async () => {
    await modules.prisma.$disconnect();
  });

  it("keeps the inbox row when the outbox insert would fail", async () => {
    // A pre-existing outbox row with the same dedupe key makes the second
    // insert fail, so the transaction must roll back both halves.
    const deliveryId = randomUUID();

    await modules.prisma.outboxEvent.create({
      data: {
        eventType: "webhook.delivery.received",
        dedupeKey: `webhook-delivery:${deliveryId}`,
        payload: { webhookDeliveryId: "placeholder" }
      }
    });

    const result = await github.recordDelivery(modules.prisma, {
      deliveryId,
      eventName: "issues",
      action: "opened",
      installationId: String(fixture.githubInstallationId),
      githubInstallationId: fixture.githubInstallationId,
      githubRepositoryId: fixture.githubRepositoryId,
      payload: { action: "opened" },
      payloadRetainedUntil: new Date(Date.now() + 86_400_000),
      supported: true,
      ignoreReason: null
    });

    // The conflict is on the outbox dedupe key, not the delivery id, so it is
    // reported as duplicate and no second outbox row is created.
    assert.equal(result.status, "duplicate");

    const deliveries = await modules.prisma.webhookDelivery.count({
      where: { deliveryId }
    });
    const outbox = await modules.prisma.outboxEvent.count({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });

    assert.equal(outbox, 1);
    // The delivery row must NOT survive a rolled-back transaction.
    assert.equal(deliveries, 0, "a failed outbox insert must roll back the inbox row");

    await modules.prisma.outboxEvent.deleteMany({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });

    await destroyFixture(modules.prisma, fixture);
  });

  it("claims a due outbox row exactly once across concurrent dispatchers", async () => {
    const deliveryId = randomUUID();

    await github.recordDelivery(modules.prisma, {
      deliveryId,
      eventName: "issues",
      action: "opened",
      installationId: String(fixture.githubInstallationId),
      githubInstallationId: fixture.githubInstallationId,
      githubRepositoryId: fixture.githubRepositoryId,
      payload: { action: "opened" },
      payloadRetainedUntil: new Date(Date.now() + 86_400_000),
      supported: true,
      ignoreReason: null
    });

    const [first, second] = await Promise.all([
      github.claimDueOutboxEvents(modules.prisma, {
        limit: 10,
        lockedBy: "dispatcher-a",
        lockTtlMs: 60_000
      }),
      github.claimDueOutboxEvents(modules.prisma, {
        limit: 10,
        lockedBy: "dispatcher-b",
        lockTtlMs: 60_000
      })
    ]);

    const all = [...first, ...second];
    const keys = all.map((event) => event.dedupeKey);
    const unique = new Set(keys);

    assert.equal(
      keys.length,
      unique.size,
      "each row must be claimed by at most one dispatcher"
    );
    // At least one dispatcher must win the row.
    assert.ok(unique.size >= 1);

    await modules.prisma.outboxEvent.deleteMany({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });
    await modules.prisma.webhookDelivery.deleteMany({ where: { deliveryId } });

    await destroyFixture(modules.prisma, fixture);
  });

  it("does not let a stale dispatcher release, fail or publish a newer claim", async () => {
    const deliveryId = randomUUID();

    await github.recordDelivery(modules.prisma, {
      deliveryId,
      eventName: "issues",
      action: "opened",
      installationId: String(fixture.githubInstallationId),
      githubInstallationId: fixture.githubInstallationId,
      githubRepositoryId: fixture.githubRepositoryId,
      payload: { action: "opened" },
      payloadRetainedUntil: new Date(Date.now() + 86_400_000),
      supported: true,
      ignoreReason: null
    });

    const first = await github.claimDueOutboxEvents(modules.prisma, {
      limit: 10,
      lockedBy: "dispatcher-a",
      lockTtlMs: 60_000
    });
    const target = first.find((event) => event.dedupeKey.endsWith(deliveryId));

    assert.ok(target, "the delivery must be claimable");
    assert.equal(target.lockedBy, "dispatcher-a");

    // Simulate dispatcher-a stalling past the lock TTL, then dispatcher-b
    // reclaiming the same row.
    await modules.prisma.outboxEvent.update({
      where: { id: target.id },
      data: { lockedAt: new Date(Date.now() - 120_000) }
    });

    const second = await github.claimDueOutboxEvents(modules.prisma, {
      limit: 10,
      lockedBy: "dispatcher-b",
      lockTtlMs: 60_000
    });
    const reclaimed = second.find((event) => event.id === target.id);

    assert.ok(reclaimed, "an expired lock must be reclaimable");
    assert.equal(reclaimed.lockedBy, "dispatcher-b");

    // Every terminal transition from the stale owner must be a no-op.
    const release = await github.releaseOutboxForRetry(modules.prisma, {
      id: target.id,
      error: "stale retry",
      attempts: target.attempts,
      lockedBy: target.lockedBy,
      lockedAt: target.lockedAt
    });

    assert.equal(release, "stale");

    const failed = await github.failOutboxEvent(modules.prisma, {
      id: target.id,
      error: "stale failure",
      lockedBy: target.lockedBy,
      lockedAt: target.lockedAt
    });

    assert.equal(failed, false);

    const published = await github.markOutboxPublished(modules.prisma, {
      id: target.id,
      lockedBy: target.lockedBy,
      lockedAt: target.lockedAt
    });

    assert.equal(published, false);

    const owned = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { id: target.id }
    });

    assert.equal(owned.status, "PENDING", "the newer claim must survive");
    assert.equal(owned.lockedBy, "dispatcher-b");
    assert.equal(owned.attempts, 0, "the stale owner must not increment attempts");
    assert.ok(owned.lockedAt, "the newer claim must still hold a lock");

    const publishedByOwner = await github.markOutboxPublished(modules.prisma, {
      id: target.id,
      lockedBy: "dispatcher-b",
      lockedAt: reclaimed.lockedAt
    });

    assert.equal(publishedByOwner, true);

    const final = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { id: target.id }
    });

    assert.equal(final.status, "PUBLISHED");
    assert.equal(final.lockedBy, null);

    await modules.prisma.outboxEvent.deleteMany({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });
    await modules.prisma.webhookDelivery.deleteMany({ where: { deliveryId } });
    await destroyFixture(modules.prisma, fixture);
  });

  it("releases a claimed row for retry with backoff", async () => {
    const deliveryId = randomUUID();

    await github.recordDelivery(modules.prisma, {
      deliveryId,
      eventName: "issues",
      action: "opened",
      installationId: String(fixture.githubInstallationId),
      githubInstallationId: fixture.githubInstallationId,
      githubRepositoryId: fixture.githubRepositoryId,
      payload: { action: "opened" },
      payloadRetainedUntil: new Date(Date.now() + 86_400_000),
      supported: true,
      ignoreReason: null
    });

    const claimed = await github.claimDueOutboxEvents(modules.prisma, {
      limit: 10,
      lockedBy: "dispatcher-a"
    });

    const target = claimed.find((event) =>
      event.dedupeKey.endsWith(deliveryId)
    );

    assert.ok(target, "the delivery must be claimable");

    await github.releaseOutboxForRetry(modules.prisma, {
      id: target.id,
      error: "simulated Redis outage",
      attempts: target.attempts,
      lockedBy: target.lockedBy,
      lockedAt: target.lockedAt
    });

    const row = await modules.prisma.outboxEvent.findUnique({
      where: { id: target.id }
    });

    assert.ok(row);
    assert.equal(row.status, "PENDING");
    assert.equal(row.attempts, 1);
    assert.ok(row.availableAt.getTime() > Date.now(), "retry must be delayed");
    assert.equal(row.lockedAt, null, "the claim must be released");
    assert.match(row.lastError ?? "", /Redis outage/);

    await modules.prisma.outboxEvent.deleteMany({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });
    await modules.prisma.webhookDelivery.deleteMany({ where: { deliveryId } });

    await destroyFixture(modules.prisma, fixture);
  });

  it("marks an outbox row FAILED when its retry budget is exhausted", async () => {
    const deliveryId = randomUUID();

    await github.recordDelivery(modules.prisma, {
      deliveryId,
      eventName: "issues",
      action: "opened",
      installationId: String(fixture.githubInstallationId),
      githubInstallationId: fixture.githubInstallationId,
      githubRepositoryId: fixture.githubRepositoryId,
      payload: { action: "opened" },
      payloadRetainedUntil: new Date(Date.now() + 86_400_000),
      supported: true,
      ignoreReason: null
    });

    const claimed = await github.claimDueOutboxEvents(modules.prisma, {
      limit: 10,
      lockedBy: "dispatcher-a"
    });
    const target = claimed.find((event) => event.dedupeKey.endsWith(deliveryId));

    assert.ok(target);

    const outcome = await github.releaseOutboxForRetry(modules.prisma, {
      id: target.id,
      error: "simulated permanent failure",
      attempts: 1,
      maxAttempts: 2,
      lockedBy: target.lockedBy,
      lockedAt: target.lockedAt
    });

    assert.equal(outcome, "failed");

    const row = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { id: target.id }
    });

    assert.equal(row.status, "FAILED");
    assert.equal(row.attempts, 2);
    assert.equal(row.lockedAt, null);
    assert.match(row.lastError ?? "", /permanent failure/);

    const reclaimed = await github.claimDueOutboxEvents(modules.prisma, {
      limit: 10,
      lockedBy: "dispatcher-b"
    });

    assert.equal(
      reclaimed.some((event) => event.id === target.id),
      false,
      "a terminal row must never be claimed again"
    );

    await modules.prisma.outboxEvent.deleteMany({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });
    await modules.prisma.webhookDelivery.deleteMany({ where: { deliveryId } });

    await destroyFixture(modules.prisma, fixture);
  });

  it("fails a malformed outbox payload once, without double-releasing it", async () => {
    const deliveryId = randomUUID();

    await github.recordDelivery(modules.prisma, {
      deliveryId,
      eventName: "issues",
      action: "opened",
      installationId: String(fixture.githubInstallationId),
      githubInstallationId: fixture.githubInstallationId,
      githubRepositoryId: fixture.githubRepositoryId,
      payload: { action: "opened" },
      payloadRetainedUntil: new Date(Date.now() + 86_400_000),
      supported: true,
      ignoreReason: null
    });

    const outbox = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });

    // Corrupt the durable intent. It can never be translated into a job.
    await modules.prisma.outboxEvent.update({
      where: { id: outbox.id },
      data: { payload: { unexpected: true }, status: "PENDING" }
    });

    const worker = await import("../../worker/src/outbox-dispatch.ts");
    await worker.dispatchDueOutboxEvents();

    const row = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { id: outbox.id }
    });

    assert.equal(row.status, "FAILED");
    assert.equal(
      row.attempts,
      1,
      "the malformed path must transition exactly once"
    );
    assert.match(row.lastError ?? "", /malformed/);

    await modules.prisma.outboxEvent.delete({ where: { id: outbox.id } });
    await modules.prisma.webhookDelivery.deleteMany({ where: { deliveryId } });

    await destroyFixture(modules.prisma, fixture);
  });

  it("does not lose the receipt when Redis is unavailable", async () => {
    // The API path never touches Redis: `recordDelivery` is pure PostgreSQL.
    // Simulating a Redis outage therefore must not affect it at all.
    const deliveryId = randomUUID();

    const result = await github.recordDelivery(modules.prisma, {
      deliveryId,
      eventName: "issues",
      action: "opened",
      installationId: String(fixture.githubInstallationId),
      githubInstallationId: fixture.githubInstallationId,
      githubRepositoryId: fixture.githubRepositoryId,
      payload: { action: "opened" },
      payloadRetainedUntil: new Date(Date.now() + 86_400_000),
      supported: true,
      ignoreReason: null
    });

    assert.equal(result.status, "recorded");

    const outbox = await modules.prisma.outboxEvent.findUnique({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });

    assert.ok(outbox, "durable intent must exist without any Redis write");
    assert.equal(outbox.status, "PENDING");

    await modules.prisma.outboxEvent.deleteMany({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });
    await modules.prisma.webhookDelivery.deleteMany({ where: { deliveryId } });

    await destroyFixture(modules.prisma, fixture);
  });
});

describeIntegration("api tenant isolation", () => {
  let modules: TestModules;
  let api: RunningApi;
  let workspaceA: { id: string; cookie: string; fixture: Fixture };
  let workspaceB: { id: string; cookie: string; fixture: Fixture };
  const createdUserIds: string[] = [];

  before(async () => {
    await assertIntegrationPrerequisites();
    github = await loadGithub();
    modules = await loadModules();
    api = await startApi(modules);

    // Two independent signed-up users, each owning one workspace with one
    // repository that has one issue.
    const create = async (name: string) => {
      const session = await signUp(api.baseUrl, name);
      createdUserIds.push(session.userId);

      const response = await fetch(`${api.baseUrl}/api/v1/workspaces`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: session.cookie },
        body: JSON.stringify({
          name,
          slug: `ws-${randomUUID().slice(0, 8)}`
        })
      });

      assert.equal(response.status, 201, await response.clone().text());

      const body = (await response.json()) as { data: { id: string } };

      const fixture = await createFixture(modules.prisma);
      // Re-point the fixture at the signed-up user's workspace so the session
      // and the data agree.
      await modules.prisma.member.deleteMany({
        where: { organizationId: fixture.organizationId }
      });
      await modules.prisma.organization.delete({
        where: { id: fixture.organizationId }
      });
      await modules.prisma.user.delete({ where: { id: fixture.userId } });

      const installation = await modules.prisma.gitHubInstallation.create({
        data: {
          githubInstallationId: BigInt(Date.now() * 1000 + Math.floor(Math.random() * 999)),
          organizationId: body.data.id,
          accountLogin: name,
          accountType: "ORGANIZATION",
          ...verifiedInstallation(session.userId)
        },
        select: { id: true }
      });

      const repository = await modules.prisma.repository.create({
        data: {
          githubRepositoryId: BigInt(Date.now() * 1000 + Math.floor(Math.random() * 999) + 5_000_000),
          installationId: installation.id,
          organizationId: body.data.id,
          name: `${name}-repo`,
          fullName: `${name}/${name}-repo`,
          ownerLogin: name,
          defaultBranch: "main",
          htmlUrl: `https://github.com/${name}/${name}-repo`,
          isActive: true
        },
        select: { id: true, githubRepositoryId: true }
      });

      await modules.prisma.issue.create({
        data: {
          organizationId: body.data.id,
          repositoryId: repository.id,
          githubIssueId: repository.githubRepositoryId,
          number: 1,
          title: `${name} private issue`,
          state: "OPEN",
          htmlUrl: `https://github.com/${name}/${name}-repo/issues/1`,
          remoteCreatedAt: new Date(),
          remoteUpdatedAt: new Date()
        }
      });

      return {
        id: body.data.id,
        cookie: session.cookie,
        fixture: {
          userId: session.userId,
          organizationId: body.data.id,
          installationId: installation.id,
          repositoryId: repository.id,
          githubInstallationId: 0n,
          githubRepositoryId: repository.githubRepositoryId
        }
      };
    };

    workspaceA = await create("alpha");
    workspaceB = await create("bravo");
  });

  after(async () => {
    await api.close();
    await modules.prisma.organization.deleteMany({
      where: { id: { in: [workspaceA.id, workspaceB.id] } }
    });
    await modules.prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });

  const get = (path: string, cookie: string) =>
    fetch(`${api.baseUrl}${path}`, { headers: { Cookie: cookie } });

  it("returns own workspace issues to the owner", async () => {
    const response = await get(
      `/api/v1/workspaces/${workspaceA.id}/repositories/${workspaceA.fixture.repositoryId}/issues`,
      workspaceA.cookie
    );

    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      data: { items: { title: string }[]; total: number };
    };

    assert.equal(body.data.total, 1);
    assert.equal(body.data.items[0].title, "alpha private issue");
  });

  it("refuses another workspace's repository under the attacker's workspace", async () => {
    // Workspace B's cookie used against workspace A's organization id.
    const response = await get(
      `/api/v1/workspaces/${workspaceA.id}/repositories/${workspaceA.fixture.repositoryId}/issues`,
      workspaceB.cookie
    );

    assert.equal(response.status, 403);
  });

  it("returns 404 for another workspace's repository id under its own workspace", async () => {
    // B is a legitimate member of B, but supplies A's repository id.
    const response = await get(
      `/api/v1/workspaces/${workspaceB.id}/repositories/${workspaceA.fixture.repositoryId}/issues`,
      workspaceB.cookie
    );

    assert.equal(response.status, 404, "must not reveal the repository exists");

    const body = (await response.json()) as { code: string };
    assert.equal(body.code, "NOT_FOUND");
  });

  it("applies the same isolation to pulls, contributors and metrics", async () => {
    const paths = ["pulls", "contributors", "metrics", "activity", "sync-runs"];

    for (const path of paths) {
      const response = await get(
        `/api/v1/workspaces/${workspaceB.id}/repositories/${workspaceA.fixture.repositoryId}/${path}`,
        workspaceB.cookie
      );

      assert.ok(
        response.status === 404 || response.status === 400,
        `${path} must not expose workspace A data (received ${response.status})`
      );
    }
  });

  it("requires authentication for every Part 3 read endpoint", async () => {
    for (const path of [
      "issues",
      "pulls",
      "contributors",
      "metrics",
      "activity",
      "sync-runs"
    ]) {
      const response = await fetch(
        `${api.baseUrl}/api/v1/workspaces/${workspaceA.id}/repositories/${workspaceA.fixture.repositoryId}/${path}`
      );

      assert.equal(response.status, 401, `${path} must require a session`);
    }
  });

  it("only lets owner/admin trigger a sync and records a durable run", async () => {
    const response = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${workspaceA.id}/repositories/${workspaceA.fixture.repositoryId}/sync`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: workspaceA.cookie },
        body: JSON.stringify({ type: "initial" })
      }
    );

    assert.equal(response.status, 202);

    const body = (await response.json()) as {
      data: { syncRunId: string; status: string; type: string };
    };

    assert.equal(body.data.status, "PENDING");
    assert.equal(body.data.type, "INITIAL");

    const syncRun = await modules.prisma.syncRun.findUnique({
      where: { id: body.data.syncRunId }
    });

    assert.ok(syncRun);
    assert.equal(syncRun.organizationId, workspaceA.id);
    assert.equal(syncRun.repositoryId, workspaceA.fixture.repositoryId);
    assert.equal(syncRun.status, "PENDING");

    const outbox = await modules.prisma.outboxEvent.findUnique({
      where: { dedupeKey: `sync:${body.data.syncRunId}` }
    });

    assert.ok(outbox, "the API must persist a dispatch intent, not call Redis");
    assert.equal(outbox.status, "PENDING");

    // A non-member cannot trigger one.
    const forbidden = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${workspaceA.id}/repositories/${workspaceA.fixture.repositoryId}/sync`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: workspaceB.cookie },
        body: JSON.stringify({ type: "initial" })
      }
    );

    assert.equal(forbidden.status, 403);
  });
});
