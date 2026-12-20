import { reconcileAnalysisUsage } from "../analysis.js";
import { Prisma, prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import {
  applyWebhookDelivery,
  IgnorableDelivery,
  OUTBOX_EVENT_TYPES,
  PermanentProcessingError
} from "@backtrack/github";
import { env } from "@backtrack/config";
import type { Job } from "bullmq";
import {
  JOB_NAMES,
  parseJobPayload,
  type DispatchOutboxPayload,
  type PruneWebhookPayloadsPayload,
  type ProcessWebhookDeliveryPayload
} from "@backtrack/queue";

import {
  claimDueOutboxEvents,
  dispatchOutboxEvent,
  releaseClaimedOutboxEvent
} from "../outbox-dispatch.js";
import { buildGithubActivityEvent } from "../notifications/github-activity.js";
import { scheduleGithubActivityNotification } from "../notifications/events.js";

/**
 * Webhook processors.
 *
 * Both handlers are idempotent:
 *  - the dispatcher claims outbox rows with a conditional update, and re-adding
 *    a job with the same stable id is a no-op;
 *  - the delivery processor transitions RECEIVED -> PROCESSING -> PROCESSED
 *    and re-runs safely if the job is retried mid-flight.
 */

/** `dispatch-outbox`: claims PENDING outbox rows and submits them to the queue. */
export const dispatchOutboxJob = async (job: Job): Promise<void> => {
  parseJobPayload(JOB_NAMES.dispatchOutbox, job.data) satisfies DispatchOutboxPayload;

  const claimed = await claimDueOutboxEvents({
    limit: 50,
    lockedBy: `worker:${process.pid}`
  });

  if (claimed.length) logger.debug({ count: claimed.length }, "Dispatching outbox events");

  for (const event of claimed) {
    try {
      await dispatchOutboxEvent(event);
    } catch (error) {
      // Release the claim with backoff so no accepted webhook is lost and the
      // retry does not wait for the lock TTL. Permanent malformed payloads
      // and exhausted retry budgets become FAILED instead of looping.
      const outcome = await releaseClaimedOutboxEvent(event, error);

      logger.error(
        {
          outboxEventId: event.id,
          eventType: event.eventType,
          outcome,
          err: { message: error instanceof Error ? error.message : "unknown" }
        },
        outcome === "failed"
          ? "Outbox dispatch failed permanently"
          : "Outbox dispatch failed; row released for retry"
      );
    }
  }

  // Never hold a dispatch claim while waiting on analysis recovery.
  if (env.AI_PROVIDER !== "disabled") {
    await reconcileAnalysisUsage().catch(() => logger.error("Analysis usage reconciliation failed"));
  }
};

/**
 * `process-webhook-delivery`: applies one stored delivery.
 *
 * The delivery's payload is read from PostgreSQL, never from the queue, so the
 * job message carries only an identifier.
 */
export const processWebhookDeliveryJob = async (job: Job): Promise<void> => {
  const payload = parseJobPayload(
    JOB_NAMES.processWebhookDelivery,
    job.data
  ) satisfies ProcessWebhookDeliveryPayload;

  const delivery = await prisma.webhookDelivery.findUnique({
    where: { id: payload.webhookDeliveryId },
    select: {
      id: true,
      eventName: true,
      action: true,
      payload: true,
      status: true,
      attemptCount: true,
      deliveryId: true,
      githubInstallationId: true,
      githubRepositoryId: true
    }
  });

  if (!delivery) {
    logger.warn(
      { webhookDeliveryId: payload.webhookDeliveryId },
      "Webhook delivery no longer exists; skipping"
    );
    return;
  }

  // Already applied: a redelivery or a duplicated queue submission is a no-op.
  if (delivery.status === "PROCESSED" || delivery.status === "IGNORED") {
    return;
  }

  await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: {
      status: "PROCESSING",
      attemptCount: { increment: 1 }
    }
  });

  try {
    const outcome = await applyWebhookDelivery({
      client: prisma,
      eventName: delivery.eventName,
      action: delivery.action,
      payload: delivery.payload
    });

    if (outcome.outcome === "processed") {
      const repository = delivery.githubRepositoryId
        ? await prisma.repository.findFirst({
            where: {
              githubRepositoryId: delivery.githubRepositoryId,
              ...(delivery.githubInstallationId
                ? {
                    installation: {
                      githubInstallationId: delivery.githubInstallationId
                    }
                  }
                : {})
            },
            select: { id: true, organizationId: true }
          })
        : null;

      const activity = repository
        ? buildGithubActivityEvent({
            eventName: delivery.eventName,
            action: delivery.action,
            payload: delivery.payload,
            deliveryId: delivery.deliveryId,
            organizationId: repository.organizationId,
            repositoryId: repository.id
          })
        : null;

      await prisma.$transaction(async (tx) => {
        if (activity) {
          await scheduleGithubActivityNotification(tx, activity);
        }

        await tx.webhookDelivery.update({
          where: { id: delivery.id },
          data: {
            status: "PROCESSED",
            processedAt: new Date(),
            lastError: null,
            ignoreReason: null
          }
        });
      });

      return;
    }

    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "IGNORED",
        processedAt: new Date(),
        ignoreReason: outcome.reason
      }
    });
  } catch (error) {
    if (error instanceof IgnorableDelivery) {
      // A delivery for an unlinked repository is not an error: record why and
      // stop retrying.
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "IGNORED",
          processedAt: new Date(),
          ignoreReason: error.reason
        }
      });

      return;
    }

    if (error instanceof PermanentProcessingError) {
      // Malformed payload: retrying cannot help.
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "FAILED",
          processedAt: new Date(),
          lastError: error.message.slice(0, 500)
        }
      });

      logger.error(
        { webhookDeliveryId: delivery.id, eventName: delivery.eventName },
        "Webhook delivery failed permanently"
      );

      return;
    }

    // Transient (database or unexpected): record a sanitized message and rethrow
    // so BullMQ applies its retry/backoff policy.
    const message = error instanceof Error ? error.message : "unknown error";

    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "RECEIVED",
        lastError: message.slice(0, 500)
      }
    });

    throw error;
  }
};

/**
 * `prune-webhook-payloads`: applies the documented retention policy.
 *
 * Payloads past `payloadRetainedUntil` are cleared only after the delivery has
 * reached a terminal state. An unprocessed `RECEIVED` row keeps its payload and
 * gets a durable recovery dispatch; a `PROCESSING` row that outlived its worker
 * is returned to `RECEIVED` and recovered the same way. Deleting a payload that
 * is still needed would make the delivery permanently unprocessable.
 *
 * The delivery row itself is always kept: it is the permanent deduplication
 * record and must outlive the payload. Clearing is per-row because Prisma's JSON
 * null and database NULL are distinct values.
 */
const TERMINAL_DELIVERY_STATUSES = ["PROCESSED", "IGNORED", "FAILED"] as const;
const RETENTION_BATCH_SIZE = 1_000;

const scheduleDeliveryRecovery = async (delivery: {
  id: string;
  deliveryId: string;
  attemptCount: number;
}): Promise<void> => {
  const dedupeKey = `webhook-delivery-recovery:${delivery.deliveryId}:${delivery.attemptCount}`;

  const row = await prisma.outboxEvent.upsert({
    where: { dedupeKey },
    create: {
      eventType: OUTBOX_EVENT_TYPES.processWebhookDelivery,
      dedupeKey,
      payload: { webhookDeliveryId: delivery.id },
      status: "PENDING",
      availableAt: new Date()
    },
    // Never resurrect a terminal outbox failure here; a new attempt gets a new
    // key because `attemptCount` is part of it.
    update: {},
    select: { id: true, status: true }
  });

  // A published recovery whose job was lost (for example Redis flushed) is
  // safe to re-publish: the processor is idempotent and the queue job id is
  // derived from this outbox row.
  if (row.status === "PUBLISHED") {
    await prisma.outboxEvent.updateMany({
      where: { id: row.id, status: "PUBLISHED" },
      data: { status: "PENDING", availableAt: new Date() }
    });

    return;
  }

  // The normal outbox terminal rule (H4) stops a broken event from spinning
  // forever. A recovery row is different: the delivery is still unprocessed
  // and its payload is still present, so a later retention sweep is an explicit
  // new recovery cycle. Without this, one long dispatch outage would strand an
  // accepted webhook permanently after its recovery row became FAILED.
  if (row.status === "FAILED") {
    await prisma.outboxEvent.updateMany({
      where: { id: row.id, status: "FAILED" },
      data: {
        status: "PENDING",
        attempts: 0,
        availableAt: new Date(),
        lastError: null,
        lockedAt: null,
        lockedBy: null
      }
    });
  }
};

export const pruneWebhookPayloadsJob = async (job: Job): Promise<void> => {
  parseJobPayload(JOB_NAMES.pruneWebhookPayloads, job.data) satisfies PruneWebhookPayloadsPayload;

  const now = new Date();
  const staleBefore = new Date(
    now.getTime() - env.WEBHOOK_PROCESSING_STALE_MINUTES * 60_000
  );

  // 1. Recover deliveries whose processing lease expired. This is independent
  //    of payload retention: a stuck PROCESSING row should be retried long
  //    before its payload is old.
  const staleProcessing = await prisma.webhookDelivery.findMany({
    where: {
      status: "PROCESSING",
      updatedAt: { lt: staleBefore }
    },
    select: {
      id: true,
      deliveryId: true,
      attemptCount: true,
      payload: true
    },
    take: RETENTION_BATCH_SIZE
  });

  const staleIds = staleProcessing.map((row) => row.id);
  const recoverableStale = staleProcessing.filter((row) => row.payload !== null);

  if (recoverableStale.length > 0) {
    await prisma.webhookDelivery.updateMany({
      where: {
        id: { in: recoverableStale.map((row) => row.id) },
        status: "PROCESSING"
      },
      data: {
        status: "RECEIVED",
        lastError: "processing lease expired; delivery requeued"
      }
    });
  }

  const expiredWithoutPayload = staleProcessing
    .filter((row) => row.payload === null)
    .map((row) => row.id);

  if (expiredWithoutPayload.length > 0) {
    // These rows were already damaged by the previous retention bug. There is
    // nothing left to replay, so make the loss explicit instead of looping.
    // The status predicate prevents overwriting a delivery another worker
    // completed between the read and this update.
    await prisma.webhookDelivery.updateMany({
      where: {
        id: { in: expiredWithoutPayload },
        status: "PROCESSING"
      },
      data: {
        status: "FAILED",
        processedAt: now,
        lastError: "payload expired before processing could be recovered"
      }
    });
  }

  // 2. Keep payloads for every unprocessed delivery whose retention deadline
  //    has passed, and make sure it has a durable dispatch intent.
  const unprocessed = await prisma.webhookDelivery.findMany({
    where: {
      status: "RECEIVED",
      payloadRetainedUntil: { not: null, lt: now },
      payload: { not: Prisma.DbNull }
    },
    select: {
      id: true,
      deliveryId: true,
      attemptCount: true
    },
    take: RETENTION_BATCH_SIZE
  });

  const recoveries = new Map<
    string,
    { id: string; deliveryId: string; attemptCount: number }
  >();
  for (const row of [...recoverableStale, ...unprocessed]) {
    recoveries.set(row.id, row);
  }

  for (const row of recoveries.values()) {
    await scheduleDeliveryRecovery(row);
  }

  // 3. Clear payloads only for terminal deliveries.
  const due = await prisma.webhookDelivery.findMany({
    where: {
      status: { in: [...TERMINAL_DELIVERY_STATUSES] },
      payloadRetainedUntil: { not: null, lt: now },
      payload: { not: Prisma.DbNull }
    },
    select: { id: true },
    take: RETENTION_BATCH_SIZE
  });

  for (const row of due) {
    await prisma.webhookDelivery.update({
      where: { id: row.id },
      data: { payload: Prisma.DbNull }
    });
  }

  logger.info(
    {
      cleared: due.length,
      recovered: recoveries.size,
      staleProcessing: staleIds.length,
      unrecoverable: expiredWithoutPayload.length
    },
    "Webhook payload retention sweep complete"
  );
};
