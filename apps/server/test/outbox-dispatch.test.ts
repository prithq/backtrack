import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import type { Queue } from "bullmq";
import type { Request } from "express";

import {
  assertIntegrationPrerequisites,
  createFixture,
  destroyFixture,
  integrationGate,
  loadModules,
  type Fixture,
  type TestModules
} from "./helpers.js";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

/**
 * Repair 1 regression: a user-triggered sync must actually reach the queue.
 *
 * The original bug was a durable outbox row (`github.sync.requested`) with no
 * dispatcher branch, so `triggerSync` returned PENDING forever. This test runs
 * the real API service, the real dispatcher and a real Redis queue.
 */

let modules: TestModules;

type WorkerDispatchModule = typeof import("../../worker/src/outbox-dispatch.ts");

describeIntegration("user-triggered sync dispatch", () => {
  let fixture: Fixture;
  let dispatch: WorkerDispatchModule;
  let queue: Queue;

  before(async () => {
    await assertIntegrationPrerequisites({ requireRedis: true });

    modules = await loadModules();

    const { checkRedisReadiness, QUEUE_NAMES, bullConnection } = await import(
      "@backtrack/queue"
    );

    const readiness = await checkRedisReadiness(2_000);
    assert.equal(
      readiness.ok,
      true,
      `Redis must be reachable for this suite: ${readiness.error ?? "unknown error"}`
    );

    dispatch = await import("../../worker/src/outbox-dispatch.ts");
    queue = new (await import("bullmq")).Queue(QUEUE_NAMES.githubSync, {
      connection: bullConnection()
    });
  });

  beforeEach(async () => {
    fixture = await createFixture(modules.prisma);

    // Remove residue from earlier suites: the dispatcher intentionally claims
    // every due row, and this test asserts on exactly one publish.
    await modules.prisma.outboxEvent.deleteMany({ where: { status: "PENDING" } });
  });

  after(async () => {
    const { closeProducers } = await import("@backtrack/queue");
    await closeProducers();

    if (queue) {
      await queue.close();
      queue.disconnect();
    }
  });

  const fakeRequest = (): Request =>
    ({
      authContext: {
        user: {
          id: fixture.userId,
          email: "fixture-owner@example.test",
          name: "Fixture Owner"
        },
        sessionId: "test-session",
        activeOrganizationId: fixture.organizationId
      }
    }) as unknown as Request;

  it("publishes github.sync.requested to the initial-sync queue", async () => {
    const { triggerSync } = await import("../src/github/sync/sync.service.ts");
    const { JOB_NAMES, buildJobId } = await import("@backtrack/queue");

    const result = await triggerSync(fakeRequest(), {
      organizationId: fixture.organizationId,
      repositoryId: fixture.repositoryId,
      type: "initial"
    });

    const outbox = await modules.prisma.outboxEvent.findUnique({
      where: { dedupeKey: `sync:${result.syncRunId}` }
    });

    assert.ok(outbox, "triggerSync must persist an outbox intent");
    assert.equal(outbox.eventType, "github.sync.requested");
    assert.deepEqual(outbox.payload, {
      repositoryId: fixture.repositoryId,
      syncRunId: result.syncRunId,
      syncType: "initial"
    });

    await dispatch.dispatchDueOutboxEvents();

    const published = await modules.prisma.outboxEvent.findUnique({
      where: { id: outbox.id }
    });

    assert.equal(published?.status, "PUBLISHED");

    const job = await queue.getJob(buildJobId("sync", result.syncRunId));

    assert.ok(job, "the dispatcher must enqueue a sync job");
    assert.equal(job.name, JOB_NAMES.initialRepositorySync);
    assert.deepEqual(job.data, {
      repositoryId: fixture.repositoryId,
      syncRunId: result.syncRunId
    });

    await job.remove();
    await modules.prisma.outboxEvent.delete({ where: { id: outbox.id } });
    await destroyFixture(modules.prisma, fixture);
  });

  it("dispatches incremental syncs to the incremental queue", async () => {
    const { triggerSync } = await import("../src/github/sync/sync.service.ts");
    const { JOB_NAMES, buildJobId } = await import("@backtrack/queue");

    const result = await triggerSync(fakeRequest(), {
      organizationId: fixture.organizationId,
      repositoryId: fixture.repositoryId,
      type: "incremental"
    });

    await dispatch.dispatchDueOutboxEvents();

    const job = await queue.getJob(buildJobId("sync", result.syncRunId));

    assert.ok(job);
    assert.equal(job.name, JOB_NAMES.incrementalRepositorySync);

    await job.remove();
    await modules.prisma.outboxEvent.deleteMany({
      where: { dedupeKey: `sync:${result.syncRunId}` }
    });
    await destroyFixture(modules.prisma, fixture);
  });
});
