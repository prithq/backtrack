import { env } from "@backtrack/config";
import { logger } from "@backtrack/logger";
import {
  JOB_NAMES,
  SCHEDULER_IDS,
  SCHEDULER_INTERVALS,
  upsertScheduler
} from "@backtrack/queue";

/**
 * Periodic jobs.
 *
 * BullMQ Job Schedulers are the only supported API in v6 (the legacy
 * repeatable-job API no longer exists). Every scheduler uses a stable id, so
 * restarting the worker updates the existing schedule instead of creating a
 * duplicate. All cron patterns run in UTC.
 */
export const registerSchedulers = async (): Promise<void> => {
  // 1. Outbox dispatcher. This is the latency of every webhook, so it runs
  //    frequently and is cheap: an empty claim returns immediately.
  await upsertScheduler(
    SCHEDULER_IDS.outboxDispatch,
    { every: SCHEDULER_INTERVALS.outboxDispatchMs },
    { name: JOB_NAMES.dispatchOutbox, data: {} }
  );

  // 2. Repository reconciliation. The interval is configurable, defaulting to
  //    every 6 hours.
  await upsertScheduler(
    SCHEDULER_IDS.repositoryReconcile,
    { every: env.GITHUB_RECONCILE_INTERVAL_HOURS * 60 * 60 * 1_000 },
    { name: JOB_NAMES.reconcileRepository, data: {} }
  );

  // 3. Daily maintenance metrics, 02:15 UTC.
  await upsertScheduler(
    SCHEDULER_IDS.metricsDaily,
    { pattern: SCHEDULER_INTERVALS.metricsDailyPattern, tz: "UTC" },
    { name: JOB_NAMES.calculateRepositoryMetrics, data: {} }
  );

  // 4. Webhook payload retention sweep, 03:45 UTC.
  await upsertScheduler(
    SCHEDULER_IDS.payloadRetention,
    { pattern: SCHEDULER_INTERVALS.payloadRetentionPattern, tz: "UTC" },
    { name: JOB_NAMES.pruneWebhookPayloads, data: {} }
  );

  // 5. Attention transition scan. Runs every six hours; persisted state means
  //    an unchanged item does not produce another notification.
  await upsertScheduler(
    SCHEDULER_IDS.attentionScan,
    { every: SCHEDULER_INTERVALS.attentionScanMs },
    { name: JOB_NAMES.scanAttention, data: {} }
  );

  logger.info(
    {
      outboxEveryMs: SCHEDULER_INTERVALS.outboxDispatchMs,
      reconcileEveryHours: env.GITHUB_RECONCILE_INTERVAL_HOURS,
      metricsPattern: SCHEDULER_INTERVALS.metricsDailyPattern,
      retentionPattern: SCHEDULER_INTERVALS.payloadRetentionPattern,
      attentionScanMs: SCHEDULER_INTERVALS.attentionScanMs
    },
    "Job schedulers registered"
  );
};
