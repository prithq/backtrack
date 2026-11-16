import { prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import {
  claimDueOutboxEvents as claimOutboxRows,
  markOutboxPublished,
  OUTBOX_EVENT_TYPES,
  releaseOutboxForRetry
} from "@backtrack/github";
import { buildJobId, enqueue, JOB_NAMES, parseJobPayload } from "@backtrack/queue";
import { z } from "zod";

/**
 * Outbox → queue bridge (publisher side).
 *
 * Producers are kept strictly separate from processors: this module owns
 * claiming rows and submitting jobs, and never applies a domain change.
 */

const webhookOutboxPayloadSchema = z.object({
  webhookDeliveryId: z.string().min(1).max(128)
});

export interface ClaimedOutboxInput {
  limit: number;
  lockedBy: string;
}

export const claimDueOutboxEvents = (input: ClaimedOutboxInput) =>
  claimOutboxRows(prisma, {
    limit: input.limit,
    lockedBy: input.lockedBy,
    lockTtlMs: 120_000
  });

export interface EnqueueWebhookInput {
  outboxEventId: string;
  dedupeKey: string;
  payload: unknown;
}

/**
 * Publishes one claimed outbox row.
 *
 * Safety under crash: the job id is derived from the delivery id, so a crash
 * between `queue.add` and `markOutboxPublished` can only resubmit an identical
 * job id (a no-op) or run an idempotent processor twice.
 */
export const enqueueWebhookDelivery = async (
  input: EnqueueWebhookInput
): Promise<void> => {
  const parsed = webhookOutboxPayloadSchema.safeParse(input.payload);

  if (!parsed.success) {
    // A malformed outbox payload cannot ever be dispatched; mark it failed so it
    // stops being claimed, and keep the error sanitized.
    await releaseOutboxForRetry(prisma, {
      id: input.outboxEventId,
      error: "outbox payload is malformed",
      attempts: 5
    });

    throw new Error("Outbox payload is malformed");
  }

  await enqueue(
    JOB_NAMES.processWebhookDelivery,
    { webhookDeliveryId: parsed.data.webhookDeliveryId },
    { jobId: buildJobId("webhook", parsed.data.webhookDeliveryId) }
  );

  await markOutboxPublished(prisma, input.outboxEventId);
};

/**
 * Dispatches every due outbox row. Used by the periodic scheduler and by the
 * immediate hint path.
 */
export const dispatchDueOutboxEvents = async (
  limit = 50
): Promise<number> => {
  const claimed = await claimDueOutboxEvents({
    limit,
    lockedBy: `dispatcher:${process.pid}`
  });

  for (const event of claimed) {
    if (event.eventType !== OUTBOX_EVENT_TYPES.processWebhookDelivery) {
      logger.warn(
        { eventType: event.eventType, outboxEventId: event.id },
        "Unknown outbox event type"
      );

      await releaseOutboxForRetry(prisma, {
        id: event.id,
        error: `unknown event type: ${event.eventType}`,
        attempts: 5
      });

      continue;
    }

    try {
      await enqueueWebhookDelivery({
        outboxEventId: event.id,
        dedupeKey: event.dedupeKey,
        payload: event.payload
      });
    } catch (error) {
      logger.error(
        {
          outboxEventId: event.id,
          err: { message: error instanceof Error ? error.message : "unknown" }
        },
        "Outbox publish failed; will retry"
      );
    }
  }

  return claimed.length;
};

export { parseJobPayload };
