import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";

import type { Job } from "bullmq";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  loadModules,
  type TestModules
} from "./helpers.js";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

/**
 * Repair 2 regression: payload retention must never delete a payload that the
 * delivery still needs.
 *
 * The original sweep cleared every expired payload regardless of status. A
 * `RECEIVED` delivery therefore became permanently unprocessable, and a
 * `PROCESSING` row left behind by a crashed worker kept its payload only until
 * the next sweep. The retention job must instead:
 *  - keep unprocessed payloads and schedule a durable recovery dispatch;
 *  - return a stale PROCESSING row to RECEIVED;
 *  - clear payloads only after a terminal outcome.
 */

type WorkerWebhookModule =
  typeof import("../../worker/src/processors/webhook.processor.ts");

describeIntegration("webhook payload retention", () => {
  let modules: TestModules;
  let worker: WorkerWebhookModule;
  const deliveryIds: string[] = [];

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    worker = await import("../../worker/src/processors/webhook.processor.ts");
  });

  beforeEach(() => {
    deliveryIds.length = 0;
  });

  after(async () => {
    if (deliveryIds.length > 0) {
      await modules.prisma.webhookDelivery.deleteMany({
        where: { deliveryId: { in: deliveryIds } }
      });
      await modules.prisma.outboxEvent.deleteMany({
        where: {
          OR: deliveryIds.map((deliveryId) => ({
            dedupeKey: {
              startsWith: `webhook-delivery-recovery:${deliveryId}:`
            }
          }))
        }
      });
    }
    await modules.prisma.$disconnect();
  });

  const seedDelivery = async (input: {
    status: "RECEIVED" | "PROCESSING" | "PROCESSED" | "IGNORED" | "FAILED";
    payload?: unknown;
    expired?: boolean;
    updatedAt?: Date;
    attemptCount?: number;
  }): Promise<string> => {
    const deliveryId = randomUUID();
    deliveryIds.push(deliveryId);

    const row = await modules.prisma.webhookDelivery.create({
      data: {
        deliveryId,
        eventName: "issues",
        action: "opened",
        status: input.status,
        payload:
          input.payload === undefined
            ? { action: "opened", issue: { number: 1 } }
            : (input.payload as never),
        payloadRetainedUntil: input.expired === false
          ? new Date(Date.now() + 86_400_000)
          : new Date(Date.now() - 86_400_000),
        attemptCount: input.attemptCount ?? 0,
        ...(input.updatedAt ? { updatedAt: input.updatedAt } : {})
      },
      select: { id: true }
    });

    return row.id;
  };

  const runSweep = async (): Promise<void> => {
    await worker.pruneWebhookPayloadsJob({ data: {} } as Job);
  };

  it("clears the payload of a terminal delivery after retention", async () => {
    const id = await seedDelivery({ status: "PROCESSED" });

    await runSweep();

    const row = await modules.prisma.webhookDelivery.findUniqueOrThrow({
      where: { id }
    });

    assert.equal(row.payload, null);
  });

  it("keeps an unprocessed RECEIVED payload and schedules recovery", async () => {
    const id = await seedDelivery({ status: "RECEIVED" });

    await runSweep();

    const row = await modules.prisma.webhookDelivery.findUniqueOrThrow({
      where: { id }
    });

    assert.ok(row.payload, "an unprocessed payload must never be deleted");
    assert.equal(row.status, "RECEIVED");

    const recovery = await modules.prisma.outboxEvent.findUnique({
      where: {
        dedupeKey: `webhook-delivery-recovery:${row.deliveryId}:${row.attemptCount}`
      }
    });

    assert.ok(recovery, "retention must leave a durable recovery dispatch");
    assert.equal(recovery.eventType, "webhook.delivery.received");
    assert.deepEqual(recovery.payload, { webhookDeliveryId: id });
  });

  it("recovers a stale PROCESSING delivery without deleting its payload", async () => {
    const id = await seedDelivery({
      status: "PROCESSING",
      updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1_000)
    });

    await runSweep();

    const row = await modules.prisma.webhookDelivery.findUniqueOrThrow({
      where: { id }
    });

    assert.equal(row.status, "RECEIVED", "the stale lease must be released");
    assert.ok(row.payload, "a stale PROCESSING payload must be kept");
    assert.match(row.lastError ?? "", /lease expired/);

    const recovery = await modules.prisma.outboxEvent.findUnique({
      where: {
        dedupeKey: `webhook-delivery-recovery:${row.deliveryId}:${row.attemptCount}`
      }
    });

    assert.ok(recovery, "a stale delivery must be requeued durably");
  });

  it("leaves a fresh PROCESSING delivery alone", async () => {
    const id = await seedDelivery({ status: "PROCESSING" });

    await runSweep();

    const row = await modules.prisma.webhookDelivery.findUniqueOrThrow({
      where: { id }
    });

    assert.equal(row.status, "PROCESSING");
    assert.ok(row.payload);

    const recovery = await modules.prisma.outboxEvent.findUnique({
      where: {
        dedupeKey: `webhook-delivery-recovery:${row.deliveryId}:${row.attemptCount}`
      }
    });

    assert.equal(recovery, null, "a live worker must not be raced by recovery");
  });

  it("does not create duplicate recovery rows when the sweep repeats", async () => {
    const id = await seedDelivery({ status: "RECEIVED" });

    await runSweep();
    await runSweep();

    const row = await modules.prisma.webhookDelivery.findUniqueOrThrow({
      where: { id }
    });

    const recoveries = await modules.prisma.outboxEvent.count({
      where: {
        dedupeKey: `webhook-delivery-recovery:${row.deliveryId}:${row.attemptCount}`
      }
    });

    assert.equal(recoveries, 1);
  });

  it("revives a terminal recovery dispatch while the delivery is still unprocessed", async () => {
    const id = await seedDelivery({ status: "RECEIVED" });

    await runSweep();

    const row = await modules.prisma.webhookDelivery.findUniqueOrThrow({
      where: { id }
    });
    const dedupeKey = `webhook-delivery-recovery:${row.deliveryId}:${row.attemptCount}`;

    const recovery = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey }
    });

    await modules.prisma.outboxEvent.update({
      where: { id: recovery.id },
      data: {
        status: "FAILED",
        attempts: 8,
        lastError: "dispatch budget exhausted"
      }
    });

    await runSweep();

    const refreshed = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey }
    });

    assert.equal(
      refreshed.status,
      "PENDING",
      "a long dispatch outage must not strand an accepted delivery"
    );
    assert.equal(refreshed.attempts, 0);
    assert.equal(refreshed.lastError, null);

    const counted = await modules.prisma.outboxEvent.count({
      where: { dedupeKey }
    });

    assert.equal(counted, 1, "recovery must reuse its row, not multiply work");
  });
});
