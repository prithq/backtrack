import { prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import {
  claimDueOutboxEvents as claimOutboxRows,
  markOutboxPublished,
  OUTBOX_EVENT_TYPES,
  releaseOutboxForRetry,
  syncRequestOutboxPayloadSchema,
  type ClaimedOutboxEvent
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
 * Releases a claimed row after a dispatch failure so it can be retried
 * promptly instead of waiting for the lock TTL to expire.
 */
export const releaseClaimedOutboxEvent = async (
  event: ClaimedOutboxEvent,
  error: unknown
): Promise<void> => {
  await releaseOutboxForRetry(prisma, {
    id: event.id,
    error: error instanceof Error ? error.message : "unknown dispatch error",
    attempts: event.attempts
  });
};

/**
 * Publishes one user-triggered sync intent.
 *
 * The job id is derived from the SyncRun id, so a dispatcher crash between
 * `queue.add` and `markOutboxPublished` can only resubmit the same job, and the
 * sync processor converges on the same run row.
 */
export const enqueueSyncRequest = async (input: {
  outboxEventId: string;
  payload: unknown;
}): Promise<void> => {
  const parsed = syncRequestOutboxPayloadSchema.safeParse(input.payload);

  if (!parsed.success) {
    throw new Error("Outbox payload is malformed");
  }

  const { repositoryId, syncRunId, syncType } = parsed.data;
  const jobName =
    syncType === "initial"
      ? JOB_NAMES.initialRepositorySync
      : JOB_NAMES.incrementalRepositorySync;

  await enqueue(
    jobName,
    { repositoryId, syncRunId },
    { jobId: buildJobId("sync", syncRunId) }
  );

  await markOutboxPublished(prisma, input.outboxEventId);
};

/**
 * Publishes a claimed outbox row according to its event type.
 *
 * Callers own the failure policy (retry, backoff, dead-letter); this function
 * only translates a durable intent into a queue job.
 */
export const dispatchOutboxEvent = async (
  event: ClaimedOutboxEvent
): Promise<void> => {
  if (event.eventType === OUTBOX_EVENT_TYPES.processWebhookDelivery) {
    await enqueueWebhookDelivery({
      outboxEventId: event.id,
      dedupeKey: event.dedupeKey,
      payload: event.payload
    });

    return;
  }

  if (event.eventType === OUTBOX_EVENT_TYPES.requestSync) {
    await enqueueSyncRequest({
      outboxEventId: event.id,
      payload: event.payload
    });

    return;
  }

  throw new Error(`Unsupported outbox event type: ${event.eventType}`);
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
    try {
      await dispatchOutboxEvent(event);
    } catch (error) {
      logger.error(
        {
          outboxEventId: event.id,
          eventType: event.eventType,
          err: { message: error instanceof Error ? error.message : "unknown" }
        },
        "Outbox publish failed; releasing row for retry"
      );

      await releaseClaimedOutboxEvent(event, error);
    }
  }

  return claimed.length;
};

export { parseJobPayload };
