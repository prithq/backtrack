import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import {
  assertIntegrationPrerequisites,
  createFixture,
  destroyFixture,
  integrationGate,
  loadModules,
  type Fixture,
  type TestModules
} from "./helpers.js";

// Keep the sweep small so fairness is observable without creating 25 rows.
process.env.GITHUB_RECONCILE_BATCH_SIZE = "3";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

/**
 * Repair 2 regression: reconciliation used to select the 25 oldest checkpoints.
 * A repository that failed before writing its checkpoint stayed at the front of
 * that list forever, so it could consume a slot on every sweep and starve
 * healthy repositories.
 *
 * Selection is now ordered by the last *attempt* and stamped before the job is
 * enqueued, which rotates failures behind work that has not been tried yet.
 */

type SyncProcessorModule =
  typeof import("../../worker/src/processors/sync.processor.ts");

const HOUR_MS = 60 * 60 * 1_000;

describeIntegration("reconciliation fairness", () => {
  let modules: TestModules;
  let processor: SyncProcessorModule;
  let fixture: Fixture;
  let repositoryIds: string[] = [];

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    processor = await import("../../worker/src/processors/sync.processor.ts");
  });

  after(async () => {
    if (fixture) {
      await destroyFixture(modules.prisma, fixture);
    }
    await modules.prisma.$disconnect();
  });

  it("rotates a repeatedly failing repository behind healthy ones", async () => {
    fixture = await createFixture(modules.prisma);
    repositoryIds = [fixture.repositoryId];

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
      const repository = await modules.prisma.repository.create({
        data: {
          githubRepositoryId: BigInt(Date.now() * 1_000 + index + 50_000),
          installationId: fixture.installationId,
          organizationId: fixture.organizationId,
          name: `healthy-${index}`,
          fullName: `fixture-org/healthy-${index}`,
          ownerLogin: "fixture-org",
          defaultBranch: "main",
          htmlUrl: `https://github.com/fixture-org/healthy-${index}`,
          isActive: true,
          syncCheckpointAt: slightlyNewer,
          lastSuccessfulSyncAt: slightlyNewer,
          reconcileAttemptedAt: null
        },
        select: { id: true }
      });

      repositoryIds.push(repository.id);
    }

    // Other suites may leave AVAILABLE repositories behind. Marking them as
    // attempted now keeps this sweep deterministic without changing the
    // production query or deleting unrelated rows.
    await modules.prisma.repository.updateMany({
      where: { id: { notIn: repositoryIds } },
      data: { reconcileAttemptedAt: new Date() }
    });

    const noopEnqueue = async (): Promise<void> => {};

    const first = await processor.fanOutReconciliation({
      enqueue: noopEnqueue
    });

    assert.equal(first.length, 3);
    assert.ok(
      first.includes(fixture.repositoryId),
      "the oldest unattempted repository must be selected first"
    );

    // The failing repository did not advance its checkpoint. A second sweep
    // immediately afterwards must not select it again while unattempted work
    // remains.
    const second = await processor.fanOutReconciliation({
      enqueue: noopEnqueue
    });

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

    const third = await processor.fanOutReconciliation({
      enqueue: noopEnqueue
    });

    assert.deepEqual(third, [], "no repository is due again immediately");
  });
});
