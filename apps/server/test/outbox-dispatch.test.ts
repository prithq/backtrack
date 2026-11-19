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

  it("publishes a committed reconciliation intent after a crash before publication", async () => {
    const { JOB_NAMES, buildJobId } = await import("@backtrack/queue");

    const run = await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        type: "RECONCILIATION",
        status: "PENDING",
        activeReconciliationKey: fixture.repositoryId
      },
      select: { id: true }
    });

    // This models the scheduler transaction: the run and durable intent are
    // committed, then the process dies before touching Redis.
    await modules.prisma.outboxEvent.create({
      data: {
        eventType: "github.reconciliation.requested",
        dedupeKey: `reconcile:${run.id}`,
        payload: {
          repositoryId: fixture.repositoryId,
          syncRunId: run.id
        },
        status: "PENDING",
        availableAt: new Date()
      }
    });

    await dispatch.dispatchDueOutboxEvents();

    const outbox = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `reconcile:${run.id}` }
    });
    const job = await queue.getJob(buildJobId("reconcile", run.id));

    assert.equal(outbox.status, "PUBLISHED");
    assert.ok(job, "the dispatcher must recover the durable intent");
    assert.equal(job.name, JOB_NAMES.reconcileRepository);
    assert.deepEqual(job.data, {
      repositoryId: fixture.repositoryId,
      syncRunId: run.id
    });

    await job.remove();
    await modules.prisma.outboxEvent.delete({
      where: { dedupeKey: `reconcile:${run.id}` }
    });
    await destroyFixture(modules.prisma, fixture);
  });

  it("does not let one broken reconciliation intent block another", async () => {
    const valid = await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        type: "RECONCILIATION",
        status: "PENDING",
        activeReconciliationKey: fixture.repositoryId
      },
      select: { id: true }
    });

    const broken = await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        type: "RECONCILIATION",
        status: "PENDING"
      },
      select: { id: true }
    });

    // Two repositories normally have separate runs; use a second repository so
    // both rows can coexist while keeping the test focused on dispatch.
    const secondRepository = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: fixture.githubRepositoryId + 99_000n,
        installationId: fixture.installationId,
        organizationId: fixture.organizationId,
        name: "second-repo",
        fullName: "fixture-org/second-repo",
        ownerLogin: "fixture-org",
        defaultBranch: "main",
        htmlUrl: "https://github.com/fixture-org/second-repo",
        isActive: true
      },
      select: { id: true }
    });

    await modules.prisma.syncRun.update({
      where: { id: broken.id },
      data: {
        repositoryId: secondRepository.id,
        activeReconciliationKey: secondRepository.id
      }
    });

    await modules.prisma.outboxEvent.createMany({
      data: [
        {
          eventType: "github.reconciliation.requested",
          dedupeKey: `reconcile:${valid.id}`,
          payload: {
            repositoryId: fixture.repositoryId,
            syncRunId: valid.id
          },
          status: "PENDING",
          availableAt: new Date()
        },
        {
          eventType: "github.reconciliation.requested",
          dedupeKey: `reconcile:${broken.id}`,
          payload: { unexpected: true },
          status: "PENDING",
          availableAt: new Date()
        }
      ]
    });

    await dispatch.dispatchDueOutboxEvents();

    const validOutbox = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `reconcile:${valid.id}` }
    });
    const brokenOutbox = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `reconcile:${broken.id}` }
    });
    const brokenRun = await modules.prisma.syncRun.findUniqueOrThrow({
      where: { id: broken.id }
    });

    assert.equal(validOutbox.status, "PUBLISHED");
    assert.equal(brokenOutbox.status, "FAILED");
    assert.equal(brokenRun.status, "FAILED");
    assert.equal(brokenRun.activeReconciliationKey, null);

    const job = await queue.getJob(
      (await import("@backtrack/queue")).buildJobId("reconcile", valid.id)
    );
    assert.ok(job);

    await job.remove();
    await modules.prisma.outboxEvent.deleteMany({
      where: { dedupeKey: { in: [`reconcile:${valid.id}`, `reconcile:${broken.id}`] } }
    });
    await destroyFixture(modules.prisma, fixture);
  });
});
