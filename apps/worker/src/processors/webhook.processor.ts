import { Prisma, prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import {
  applyWebhookDelivery,
  IgnorableDelivery,
  PermanentProcessingError
} from "@backtrack/github";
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

  if (claimed.length === 0) {
    return;
  }

  logger.debug({ count: claimed.length }, "Dispatching outbox events");

  for (const event of claimed) {
    try {
      await dispatchOutboxEvent(event);
    } catch (error) {
      // Release the claim with backoff so no accepted webhook is lost and the
      // retry does not wait for the lock TTL.
      logger.error(
        {
          outboxEventId: event.id,
          eventType: event.eventType,
          err: { message: error instanceof Error ? error.message : "unknown" }
        },
        "Outbox dispatch failed; row released for retry"
      );

      await releaseClaimedOutboxEvent(event, error);
    }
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
      attemptCount: true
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
      await prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "PROCESSED",
          processedAt: new Date(),
          lastError: null,
          ignoreReason: null
        }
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
 * Payloads past `payloadRetainedUntil` are cleared, but the delivery row itself
 * is kept: it is the permanent deduplication record and must outlive the
 * payload. Clearing is per-row because Prisma's JSON null and database NULL are
 * distinct values.
 */
export const pruneWebhookPayloadsJob = async (job: Job): Promise<void> => {
  parseJobPayload(JOB_NAMES.pruneWebhookPayloads, job.data) satisfies PruneWebhookPayloadsPayload;

  const now = new Date();

  const due = await prisma.webhookDelivery.findMany({
    where: {
      payloadRetainedUntil: { not: null, lt: now },
      payload: { not: Prisma.DbNull }
    },
    select: { id: true },
    take: 1_000
  });

  for (const row of due) {
    await prisma.webhookDelivery.update({
      where: { id: row.id },
      data: { payload: Prisma.DbNull }
    });
  }

  logger.info({ cleared: due.length }, "Webhook payload retention sweep complete");
};
