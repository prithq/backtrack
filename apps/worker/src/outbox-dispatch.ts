import { analysisEvent } from "./analysis.js";
import { randomUUID } from "node:crypto";

import { prisma } from "@backtrack/database";
import { env } from "@backtrack/config";
import { logger } from "@backtrack/logger";
import {
  claimDueOutboxEvents as claimOutboxRows,
  failOutboxEvent,
  markOutboxPublished,
  OUTBOX_EVENT_TYPES,
  actionRequestOutboxPayloadSchema,
  PermanentOutboxError,
  reconciliationRequestOutboxPayloadSchema,
  releaseOutboxForRetry,
  syncRequestOutboxPayloadSchema,
  type ClaimedOutboxEvent,
  type OutboxReleaseOutcome
} from "@backtrack/github";
import { buildJobId, enqueue, JOB_NAMES, parseJobPayload } from "@backtrack/queue";
import { notificationEventSchema } from "@backtrack/shared";
import { z } from "zod";

import { scheduleActionNotification } from "./notifications/events.js";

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
  /** Claim token proving this dispatcher still owns the row. */
  lockedBy: string;
  /** Exact claim timestamp, a generation guard against ABA claims. */
  lockedAt: Date;
  recoveredAt?: Date | null;
}

/**
 * Publishes one claimed outbox row.
 *
 * Safety under crash: the job id is derived from the delivery id, so a crash
 * between `queue.add` and `markOutboxPublished` can only resubmit an identical
 * job id (a no-op) or run an idempotent processor twice.
 *
 * Safety under a stale claim: if another dispatcher has reclaimed the row, the
 * conditional publish update returns `false`. The job may already be queued,
 * but the stale dispatcher must not overwrite the new owner's state.
 */
export const enqueueWebhookDelivery = async (
  input: EnqueueWebhookInput
): Promise<void> => {
  const parsed = webhookOutboxPayloadSchema.safeParse(input.payload);

  if (!parsed.success) {
    // A malformed outbox payload can never be dispatched. The caller owns the
    // claim and marks this one FAILED exactly once; do not release it here or
    // the row would transition twice.
    throw new PermanentOutboxError("Outbox payload is malformed");
  }

  await enqueue(
    JOB_NAMES.processWebhookDelivery,
    { webhookDeliveryId: parsed.data.webhookDeliveryId },
    {
      // The outbox row id is part of the job id so a durable recovery attempt
      // is never deduplicated against an older failed/completed job for the
      // same delivery. Re-claiming the same outbox row still produces the same
      // id, so a dispatcher crash remains idempotent.
      jobId: buildJobId(
        "webhook",
        parsed.data.webhookDeliveryId,
        input.outboxEventId
      )
    }
  );

  await publishClaim(input.outboxEventId, input.lockedBy, input.lockedAt);
};

/**
 * Releases a claimed row after a dispatch failure so it can be retried
 * promptly instead of waiting for the lock TTL to expire. A permanent payload
 * error, or exhausting `OUTBOX_MAX_ATTEMPTS`, marks the row terminal.
 */
export const releaseClaimedOutboxEvent = async (
  event: ClaimedOutboxEvent,
  error: unknown
): Promise<OutboxReleaseOutcome> => {
  if (event.eventType !== analysisEvent) return release(prisma, event, error);
  // Both dispatcher entry points release claims here. A rollback leaves the
  // original claim recoverable rather than stranding a pending analysis.
  return prisma.$transaction(async tx => {
    const outcome = await release(tx, event, error);
    if (outcome === "failed") {
      const payload = z.object({ analysisId: z.string(), attempt: z.number().int().min(1).max(4) }).safeParse(event.payload);
      if (payload.success && event.dedupeKey === buildJobId("analysis", payload.data.analysisId, payload.data.attempt)) {
        await tx.analysis.updateMany({
          where: { id: payload.data.analysisId, attempts: payload.data.attempt - 1, status: "PENDING" },
          data: { status: "FAILED", failure: "dispatch", completedAt: new Date() }
        });
      }
    }
    return outcome;
  });
};

const release = async (
  client: Pick<typeof prisma, "outboxEvent">,
  event: ClaimedOutboxEvent,
  error: unknown
): Promise<OutboxReleaseOutcome> => {
  const message =
    error instanceof Error ? error.message : "unknown dispatch error";

  if (error instanceof PermanentOutboxError) {
    const failed = await failOutboxEvent(client, {
      id: event.id,
      error: message,
      lockedBy: event.lockedBy,
      lockedAt: event.lockedAt
    });

    return failed ? "failed" : "stale";
  }

  return releaseOutboxForRetry(client, {
    id: event.id,
    error: message,
    attempts: event.attempts,
    lockedBy: event.lockedBy,
    lockedAt: event.lockedAt,
    maxAttempts: env.OUTBOX_MAX_ATTEMPTS
  });
};

const publishClaim = async (
  outboxEventId: string,
  lockedBy: string,
  lockedAt: Date
): Promise<void> => {
  const published = await markOutboxPublished(prisma, {
    id: outboxEventId,
    lockedBy,
    lockedAt
  });

  if (!published) {
    logger.warn(
      { outboxEventId },
      "Outbox claim was lost before publish; leaving the row to its new owner"
    );
  }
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
  lockedBy: string;
  lockedAt: Date;
}): Promise<void> => {
  const parsed = syncRequestOutboxPayloadSchema.safeParse(input.payload);

  if (!parsed.success) {
    throw new PermanentOutboxError("Outbox payload is malformed");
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

  await publishClaim(input.outboxEventId, input.lockedBy, input.lockedAt);
};

/**
 * Publishes one reconciliation intent. The scheduler committed the `SyncRun`
 * and this intent together, so a crash before publication is recovered by the
 * next dispatcher sweep instead of leaving a PENDING run with no job.
 */
export const enqueueReconciliationRequest = async (input: {
  outboxEventId: string;
  payload: unknown;
  lockedBy: string;
  lockedAt: Date;
}): Promise<void> => {
  const parsed = reconciliationRequestOutboxPayloadSchema.safeParse(
    input.payload
  );

  if (!parsed.success) {
    throw new PermanentOutboxError("Outbox payload is malformed");
  }

  await enqueue(
    JOB_NAMES.reconcileRepository,
    {
      repositoryId: parsed.data.repositoryId,
      syncRunId: parsed.data.syncRunId
    },
    { jobId: buildJobId("reconcile", parsed.data.syncRunId) }
  );

  await publishClaim(input.outboxEventId, input.lockedBy, input.lockedAt);
};

/**
 * Publishes one user-requested GitHub action. The action row is created in the
 * same transaction as this intent, so a crash before publication is recovered
 * by the next dispatcher sweep rather than losing the request.
 */
export const enqueueActionRequest = async (input: {
  outboxEventId: string;
  payload: unknown;
  lockedBy: string;
  lockedAt: Date;
  recoveredAt?: Date | null;
}): Promise<void> => {
  const parsed = actionRequestOutboxPayloadSchema.safeParse(input.payload);

  if (!parsed.success) {
    throw new PermanentOutboxError("Outbox payload is malformed");
  }

  await enqueue(
    JOB_NAMES.executeGitHubAction,
    { actionId: parsed.data.actionId },
    { jobId: buildJobId("action", parsed.data.actionId, input.recoveredAt?.getTime() ?? 0) }
  );

  await publishClaim(input.outboxEventId, input.lockedBy, input.lockedAt);
};

/**
 * Publishes one durable notification event. The job id is derived from the
 * outbox row, so a dispatcher crash between enqueue and publish can only submit
 * the same job again. The processor is idempotent.
 */
export const enqueueNotificationEvent = async (input: {
  outboxEventId: string;
  payload: unknown;
  lockedBy: string;
  lockedAt: Date;
  recoveredAt?: Date | null;
}): Promise<void> => {
  const parsed = notificationEventSchema.safeParse(input.payload);

  if (!parsed.success) {
    throw new PermanentOutboxError("Notification event payload is malformed");
  }

  await enqueue(
    JOB_NAMES.processNotificationEvent,
    { outboxEventId: input.outboxEventId },
    { jobId: buildJobId("notification", input.outboxEventId, input.recoveredAt?.getTime() ?? 0) }
  );

  await publishClaim(input.outboxEventId, input.lockedBy, input.lockedAt);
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
  if (event.eventType === analysisEvent) {
    const payload = parseJobPayload(JOB_NAMES.analyze, event.payload);
    if (event.dedupeKey !== buildJobId("analysis", payload.analysisId, payload.attempt))
      throw new PermanentOutboxError("Invalid analysis identity");
    await enqueue(JOB_NAMES.analyze, payload, { jobId: event.dedupeKey });
    await publishClaim(event.id, event.lockedBy, event.lockedAt);
    return;
  }

  if (event.eventType === OUTBOX_EVENT_TYPES.processWebhookDelivery) {
    await enqueueWebhookDelivery({
      outboxEventId: event.id,
      dedupeKey: event.dedupeKey,
      payload: event.payload,
      lockedBy: event.lockedBy,
      lockedAt: event.lockedAt
    });

    return;
  }

  if (event.eventType === OUTBOX_EVENT_TYPES.requestSync) {
    await enqueueSyncRequest({
      outboxEventId: event.id,
      payload: event.payload,
      lockedBy: event.lockedBy,
      lockedAt: event.lockedAt
    });

    return;
  }

  if (event.eventType === OUTBOX_EVENT_TYPES.requestReconciliation) {
    await enqueueReconciliationRequest({
      outboxEventId: event.id,
      payload: event.payload,
      lockedBy: event.lockedBy,
      lockedAt: event.lockedAt
    });

    return;
  }

  if (event.eventType === OUTBOX_EVENT_TYPES.requestAction) {
    await enqueueActionRequest({
      outboxEventId: event.id,
      payload: event.payload,
      lockedBy: event.lockedBy,
      lockedAt: event.lockedAt,
      recoveredAt: event.recoveredAt
    });

    return;
  }

  if (event.eventType === OUTBOX_EVENT_TYPES.emitNotification) {
    await enqueueNotificationEvent({
      outboxEventId: event.id,
      payload: event.payload,
      lockedBy: event.lockedBy,
      lockedAt: event.lockedAt,
      recoveredAt: event.recoveredAt
    });

    return;
  }

  throw new Error(`Unsupported outbox event type: ${event.eventType}`);
};

/**
 * A reconciliation intent that exhausts its dispatch budget must not leave the
 * associated SyncRun permanently active: that would block every future sweep
 * for the repository. Mark it FAILED and release the active-run key so the
 * next reconciliation interval can try again.
 */
const failReconciliationRun = async (
  event: ClaimedOutboxEvent,
  message: string
): Promise<void> => {
  const parsed = reconciliationRequestOutboxPayloadSchema.safeParse(
    event.payload
  );

  // A malformed payload cannot be parsed, but the dedupe key is written by the
  // scheduler and still identifies the run. This prevents a corrupt intent from
  // leaving a permanently active run.
  const syncRunId = parsed.success
    ? parsed.data.syncRunId
    : event.dedupeKey.startsWith("reconcile:")
      ? event.dedupeKey.slice("reconcile:".length)
      : null;

  if (!syncRunId) {
    return;
  }

  await prisma.syncRun.updateMany({
    where: {
      id: syncRunId,
      status: "PENDING"
    },
    data: {
      status: "FAILED",
      completedAt: new Date(),
      error: message.slice(0, 1_000),
      activeReconciliationKey: null
    }
  });
};

/**
 * A permanently undispatchable action intent must not leave the audit row in
 * PENDING forever. Mark it FAILED so the UI stops polling and the failure is
 * visible with the rest of the action history.
 */
const failActionRequest = async (
  event: ClaimedOutboxEvent,
  message: string
): Promise<void> => {
  const parsed = actionRequestOutboxPayloadSchema.safeParse(event.payload);
  if (!parsed.success) return;

  await prisma.maintenanceAction.updateMany({
    where: { id: parsed.data.actionId, status: "PENDING", repository: { installation: { verifiedAt: { not: null } } } },
    data: {
      status: "FAILED",
      errorCode: "OUTBOX_FAILED",
      errorMessage: message.slice(0, 1_000),
      completedAt: new Date()
    }
  });

  // Best effort: an outbox failure while recording the failure must not stop
  // the action from being visibly terminal. The same rule applies to the
  // action processor below.
  await scheduleActionNotification(prisma, parsed.data.actionId).catch((error) => {
    logger.error(
      {
        actionId: parsed.data.actionId,
        err: { message: error instanceof Error ? error.message : "unknown" }
      },
      "Could not schedule failure notification"
    );
  });
};

/**
 * Dispatches every due outbox row. Used by the periodic scheduler and by the
 * immediate hint path.
 *
 * Each claim sweep uses a unique owner token. Conditional updates in the
 * outbox package prove ownership, so a dispatcher that stalls past the lock TTL
 * cannot release, fail or publish a row that another dispatcher has reclaimed.
 */
export const dispatchDueOutboxEvents = async (
  limit = 50
): Promise<number> => {
  const claimed = await claimDueOutboxEvents({
    limit,
    lockedBy: `dispatcher:${process.pid}:${randomUUID()}`
  });

  for (const event of claimed) {
    try {
      await dispatchOutboxEvent(event);
    } catch (error) {
      const outcome = await releaseClaimedOutboxEvent(event, error);
      const message =
        error instanceof Error ? error.message : "unknown dispatch error";

      if (outcome === "failed") {
        await failReconciliationRun(event, message);
        if (event.eventType === OUTBOX_EVENT_TYPES.requestAction) {
          await failActionRequest(event, message);
        }
      }

      logger.error(
        {
          outboxEventId: event.id,
          eventType: event.eventType,
          outcome,
          err: { message }
        },
        outcome === "failed"
          ? "Outbox publish failed permanently"
          : outcome === "stale"
            ? "Outbox publish failed after the claim was lost"
            : "Outbox publish failed; row released for retry"
      );
    }
  }

  return claimed.length;
};

export { parseJobPayload };
