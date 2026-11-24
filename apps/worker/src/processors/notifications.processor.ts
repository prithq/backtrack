import { prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import {
  JOB_NAMES,
  parseJobPayload,
  type ProcessNotificationEventPayload,
  type ScanAttentionPayload
} from "@backtrack/queue";
import { notificationEventSchema, NOTIFICATION_OUTBOX_EVENT_TYPE } from "@backtrack/shared";
import type { Job } from "bullmq";

import {
  logNotificationResult,
  processNotificationEvent
} from "../notifications/service.js";
import { scanAttentionBatch } from "../notifications/attention-scan.js";

/**
 * Notification processors.
 *
 * `process-notification-event` reads the durable outbox row, validates the
 * stored event, resolves recipients, and writes notification rows idempotently.
 * A database failure throws so BullMQ retries. A malformed payload is logged
 * and skipped: only this event is affected, and retrying cannot repair it.
 *
 * `scan-attention` is the periodic transition detector. It never sends mail or
 * any out-of-app message; it only schedules in-app notification events.
 */

export const processNotificationEventJob = async (job: Job): Promise<void> => {
  const payload = parseJobPayload(
    JOB_NAMES.processNotificationEvent,
    job.data
  ) satisfies ProcessNotificationEventPayload;

  const row = await prisma.outboxEvent.findUnique({
    where: { id: payload.outboxEventId },
    select: { id: true, eventType: true, payload: true }
  });

  if (!row) {
    logger.warn(
      { outboxEventId: payload.outboxEventId },
      "Notification event no longer exists; skipping"
    );
    return;
  }

  if (row.eventType !== NOTIFICATION_OUTBOX_EVENT_TYPE) {
    logger.warn(
      { outboxEventId: row.id, eventType: row.eventType },
      "Notification job referenced a non-notification outbox event; skipping"
    );
    return;
  }

  const parsed = notificationEventSchema.safeParse(row.payload);

  if (!parsed.success) {
    logger.error(
      { outboxEventId: row.id },
      "Notification event payload is malformed; skipping"
    );
    return;
  }

  const created = await processNotificationEvent(parsed.data);
  logNotificationResult(parsed.data, created);
};

export const scanAttentionJob = async (job: Job): Promise<void> => {
  const payload = parseJobPayload(
    JOB_NAMES.scanAttention,
    job.data
  ) satisfies ScanAttentionPayload;

  const result = await scanAttentionBatch(prisma, {
    repositoryId: payload.repositoryId
  });

  logger.debug({ ...result }, "Attention scan job complete");
};
