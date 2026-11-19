import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";

import type * as GitHubModule from "@backtrack/github";

import {
  assertIntegrationPrerequisites,
  createFixture,
  destroyFixture,
  integrationGate,
  loadModules,
  type Fixture,
  type TestModules
} from "./helpers.js";

// Keep the sweep small so fairness and concurrency are observable without
// creating dozens of rows.
process.env.GITHUB_RECONCILE_BATCH_SIZE = "3";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

/**
 * Repair 2.1 / H6 corrections:
 *
 *  - a repository can have at most one active reconciliation `SyncRun`;
 *  - concurrent sweeps atomically claim different repositories;
 *  - the `SyncRun` and its durable outbox intent commit together, so a crash
 *    before Redis publication is recoverable;
 *  - an enqueue failure leaves retryable durable intent, not an orphaned run;
 *  - one repository's failure does not abort scheduling for the rest;
 *  - stale active runs are recovered instead of blocking reconciliation
 *    forever;
 *  - archived repositories are excluded from reconciliation.
 */

type SyncProcessorModule =
  typeof import("../../worker/src/processors/sync.processor.ts");

type DatabaseModule = typeof import("@backtrack/database");

const HOUR_MS = 60 * 60 * 1_000;

describeIntegration("reconciliation scheduling", () => {
  let modules: TestModules;
  let database: DatabaseModule;
  let github: typeof GitHubModule;
  let processor: SyncProcessorModule;
  let fixture: Fixture;

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    database = await import("@backtrack/database");
    github = await import("@backtrack/github");
    processor = await import("../../worker/src/processors/sync.processor.ts");
  });

  beforeEach(async () => {
    fixture = await createFixture(modules.prisma);
  });

  afterEach(async () => {
    if (fixture) {
      const runs = await modules.prisma.syncRun.findMany({
        where: { organizationId: fixture.organizationId },
        select: { id: true }
      });

      await modules.prisma.outboxEvent.deleteMany({
        where: { dedupeKey: { in: runs.map((run) => `reconcile:${run.id}`) } }
      });

      await destroyFixture(modules.prisma, fixture);
    }
  });

  after(async () => {
    await modules.prisma.$disconnect();
  });

  const createDueRepository = async (
    index: number,
    options: { checkpointAgeMs?: number } = {}
  ): Promise<string> => {
    const checkpointAge = options.checkpointAgeMs ?? 30 * 24 * HOUR_MS;

    const repository = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + index + 500_000),
        installationId: fixture.installationId,
        organizationId: fixture.organizationId,
        name: `due-${index}`,
        fullName: `fixture-org/due-${index}`,
        ownerLogin: "fixture-org",
        defaultBranch: "main",
        htmlUrl: `https://github.com/fixture-org/due-${index}`,
        isActive: true,
        syncCheckpointAt: new Date(Date.now() - checkpointAge),
        lastSuccessfulSyncAt: new Date(Date.now() - checkpointAge),
        reconcileAttemptedAt: null
      },
      select: { id: true }
    });

    return repository.id;
  };

  const markOtherRepositoriesAttempted = async (
    repositoryIds: string[]
  ): Promise<void> => {
    await modules.prisma.repository.updateMany({
      where: { id: { notIn: repositoryIds } },
      data: { reconcileAttemptedAt: new Date() }
    });
  };

  const activeRunsFor = (repositoryId: string) =>
    modules.prisma.syncRun.findMany({
      where: {
        repositoryId,
        type: "RECONCILIATION",
        status: { in: ["PENDING", "RUNNING"] }
      },
      select: { id: true, status: true, activeReconciliationKey: true }
    });

  it("rotates a repeatedly failing repository behind healthy ones", async () => {
    const repositoryIds = [fixture.repositoryId];

    const old = new Date(Date.now() - 30 * 24 * HOUR_MS);
    const slightlyNewer = new Date(Date.now() - 10 * 24 * HOUR_MS);

    // The fixture repository has the oldest checkpoint: under the old ordering
    // it was always selected first, even after repeated failures.
    await modules.prisma.repository.update({
      where: { id: fixture.repositoryId },
      data: {
        syncCheckpointAt: old,
        lastSuccessfulSyncAt: old,
        reconcileAttemptedAt: null
      }
    });

    for (let index = 0; index < 4; index += 1) {
      repositoryIds.push(await createDueRepository(index, {
        checkpointAgeMs: 10 * 24 * HOUR_MS
      }));
    }

    await markOtherRepositoriesAttempted(repositoryIds);

    const first = await processor.fanOutReconciliation();

    assert.equal(first.length, 3);
    assert.ok(
      first.includes(fixture.repositoryId),
      "the oldest unattempted repository must be selected first"
    );

    // The failing repository did not advance its checkpoint. A second sweep
    // immediately afterwards must not select it again while unattempted work
    // remains.
    const second = await processor.fanOutReconciliation();

    assert.equal(second.length, 2);
    assert.equal(
      second.includes(fixture.repositoryId),
      false,
      "a failed repository must rotate behind healthy work"
    );
    assert.deepEqual(
      [...new Set([...first, ...second])].sort(),
      [...repositoryIds].sort(),
      "both sweeps together must cover every due repository"
    );

    const third = await processor.fanOutReconciliation();

    assert.deepEqual(third, [], "no repository is due again immediately");
  });

  it("claims each candidate exactly once across independent connections", async () => {
    const repositoryIds = [fixture.repositoryId];

    for (let index = 0; index < 3; index += 1) {
      repositoryIds.push(await createDueRepository(index));
    }

    await markOtherRepositoriesAttempted(repositoryIds);

    const firstClient = database.createPrismaClient();
    const secondClient = database.createPrismaClient();

    try {
      const [first, second] = await Promise.all([
        processor.fanOutReconciliation({ client: firstClient }),
        processor.fanOutReconciliation({ client: secondClient })
      ]);

      const scheduled = [...first, ...second];

      assert.equal(
        new Set(scheduled).size,
        scheduled.length,
        "a repository must never be claimed by two sweeps"
      );
      assert.deepEqual(
        [...new Set(scheduled)].sort(),
        [...repositoryIds].sort(),
        "both sweeps together must schedule every due repository"
      );
    } finally {
      await firstClient.$disconnect();
      await secondClient.$disconnect();
    }

    for (const repositoryId of repositoryIds) {
      const runs = await activeRunsFor(repositoryId);

      assert.equal(runs.length, 1, "exactly one active run per repository");
      assert.equal(runs[0].status, "PENDING");
      assert.equal(runs[0].activeReconciliationKey, repositoryId);

      const outbox = await modules.prisma.outboxEvent.findUnique({
        where: { dedupeKey: `reconcile:${runs[0].id}` }
      });

      assert.ok(outbox, "every run must have a durable dispatch intent");
      assert.equal(outbox.status, "PENDING");
      assert.equal(outbox.eventType, "github.reconciliation.requested");
    }
  });

  it("does not duplicate an active run on a repeated sweep", async () => {
    await markOtherRepositoriesAttempted([fixture.repositoryId]);

    const first = await processor.fanOutReconciliation();
    assert.deepEqual(first, [fixture.repositoryId]);

    const second = await processor.fanOutReconciliation();
    assert.deepEqual(second, [], "the active run must exclude the repository");

    const runs = await activeRunsFor(fixture.repositoryId);
    assert.equal(runs.length, 1);

    const outboxCount = await modules.prisma.outboxEvent.count({
      where: { dedupeKey: `reconcile:${runs[0].id}` }
    });
    assert.equal(outboxCount, 1);
  });

  it("keeps retryable durable intent when publication fails", async () => {
    await markOtherRepositoriesAttempted([fixture.repositoryId]);

    const scheduled = await processor.fanOutReconciliation();
    assert.deepEqual(scheduled, [fixture.repositoryId]);

    const [run] = await activeRunsFor(fixture.repositoryId);
    const outbox = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `reconcile:${run.id}` }
    });

    const claimed = await github.claimDueOutboxEvents(modules.prisma, {
      limit: 50,
      lockedBy: "dispatcher-a"
    });
    const event = claimed.find((candidate) => candidate.id === outbox.id);

    assert.ok(event, "the durable intent must be claimable");

    // Simulate Redis being unavailable during publication.
    const outcome = await github.releaseOutboxForRetry(modules.prisma, {
      id: event.id,
      error: "simulated Redis outage",
      attempts: event.attempts,
      lockedBy: event.lockedBy
    });

    assert.equal(outcome, "retry");

    const runAfter = await modules.prisma.syncRun.findUniqueOrThrow({
      where: { id: run.id }
    });
    const outboxAfter =
      await modules.prisma.outboxEvent.findUniqueOrThrow({
        where: { id: outbox.id }
      });

    assert.equal(
      runAfter.status,
      "PENDING",
      "the run must remain durable, not disappear"
    );
    assert.equal(outboxAfter.status, "PENDING");
    assert.equal(outboxAfter.attempts, 1);

    // The same durable row must be reclaimable once its backoff elapses; this
    // is the recovery path after a crash between commit and publication.
    await modules.prisma.outboxEvent.update({
      where: { id: outbox.id },
      data: { availableAt: new Date(Date.now() - 1) }
    });

    const reclaimed = await github.claimDueOutboxEvents(modules.prisma, {
      limit: 50,
      lockedBy: "dispatcher-b"
    });

    assert.equal(
      reclaimed.some((candidate) => candidate.id === outbox.id),
      true,
      "the durable intent must be recoverable"
    );
  });

  it("continues scheduling after one repository claim fails", async () => {
    // `first` is ordered before `second` (older checkpoint).
    const first = fixture.repositoryId;
    const second = await createDueRepository(1, {
      checkpointAgeMs: 10 * 24 * HOUR_MS
    });

    await modules.prisma.repository.update({
      where: { id: first },
      data: { syncCheckpointAt: new Date(Date.now() - 30 * 24 * HOUR_MS) }
    });

    // Force the first claim to violate the active-run uniqueness constraint.
    // The run is attached to the second repository so the candidate query does
    // not exclude the first one itself; only the create fails.
    await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: second,
        type: "INITIAL",
        status: "PENDING",
        activeReconciliationKey: first
      }
    });

    await markOtherRepositoriesAttempted([first, second]);

    const scheduled = await processor.fanOutReconciliation();

    assert.deepEqual(
      scheduled,
      [second],
      "a failure for one repository must not stop later repositories"
    );

    const firstRuns = await activeRunsFor(first);
    assert.equal(firstRuns.length, 0);
    assert.equal(
      (await modules.prisma.repository.findUniqueOrThrow({
        where: { id: first },
        select: { reconcileAttemptedAt: true }
      })).reconcileAttemptedAt,
      null,
      "a failed claim must not consume the attempt stamp"
    );

    const secondRuns = await activeRunsFor(second);
    assert.equal(secondRuns.length, 1);

    // Removing the artificial conflict lets the next sweep schedule the first.
    await modules.prisma.syncRun.deleteMany({
      where: {
        repositoryId: second,
        activeReconciliationKey: first
      }
    });

    const retried = await processor.fanOutReconciliation();
    assert.deepEqual(retried, [first]);
  });

  it("recovers a PENDING run with no durable intent", async () => {
    await markOtherRepositoriesAttempted([fixture.repositoryId]);

    const orphan = await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        type: "RECONCILIATION",
        status: "PENDING",
        activeReconciliationKey: fixture.repositoryId
      },
      select: { id: true }
    });

    const scheduled = await processor.fanOutReconciliation();

    assert.deepEqual(scheduled, [fixture.repositoryId]);

    const recovered = await modules.prisma.syncRun.findUniqueOrThrow({
      where: { id: orphan.id }
    });

    assert.equal(recovered.status, "FAILED");
    assert.equal(recovered.activeReconciliationKey, null);
    assert.match(recovered.error ?? "", /durable dispatch intent/);

    const active = await activeRunsFor(fixture.repositoryId);
    assert.equal(active.length, 1);
    assert.notEqual(active[0].id, orphan.id);

    const outbox = await modules.prisma.outboxEvent.findUnique({
      where: { dedupeKey: `reconcile:${active[0].id}` }
    });
    assert.ok(outbox);
  });

  it("recovers a stale RUNNING run so the repository is not blocked", async () => {
    const run = await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        type: "RECONCILIATION",
        status: "RUNNING",
        phase: "ISSUES",
        startedAt: new Date(Date.now() - 3 * HOUR_MS),
        activeReconciliationKey: fixture.repositoryId
      },
      select: { id: true }
    });

    // `updatedAt` is managed by Prisma, so backdate it directly to model a
    // worker that stopped reporting progress.
    await modules.prisma.$executeRaw`
      UPDATE "sync_run"
      SET "updatedAt" = ${new Date(Date.now() - 2 * HOUR_MS)}
      WHERE "id" = ${run.id}
    `;

    const recovered = await processor.recoverStaleReconciliationRuns({
      staleAfterMs: HOUR_MS
    });

    assert.equal(recovered, 1);

    const row = await modules.prisma.syncRun.findUniqueOrThrow({
      where: { id: run.id }
    });

    assert.equal(row.status, "FAILED");
    assert.equal(row.activeReconciliationKey, null);
    assert.match(row.error ?? "", /stale RUNNING/);
  });

  it("excludes archived repositories from reconciliation", async () => {
    await modules.prisma.repository.update({
      where: { id: fixture.repositoryId },
      data: { isArchived: true }
    });

    await markOtherRepositoriesAttempted([fixture.repositoryId]);

    const scheduled = await processor.fanOutReconciliation();

    assert.deepEqual(scheduled, []);
    assert.equal((await activeRunsFor(fixture.repositoryId)).length, 0);
  });

  it("excludes repositories whose installation is no longer active", async () => {
    await modules.prisma.gitHubInstallation.update({
      where: { id: fixture.installationId },
      data: { status: "SUSPENDED", suspendedAt: new Date() }
    });

    // Simulate a late repository re-add restoring availability while the
    // installation is still suspended.
    await modules.prisma.repository.update({
      where: { id: fixture.repositoryId },
      data: { availability: "AVAILABLE", isActive: true }
    });

    await markOtherRepositoriesAttempted([fixture.repositoryId]);

    const scheduled = await processor.fanOutReconciliation();

    assert.deepEqual(scheduled, []);
    assert.equal((await activeRunsFor(fixture.repositoryId)).length, 0);
  });
});
