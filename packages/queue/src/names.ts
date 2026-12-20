/**
 * Queue and job identifiers.
 *
 * These strings are part of the internal contract between the API (which never
 * imports BullMQ) and the worker. They are exported from a single module so the
 * outbox dispatcher and the processors can never disagree about a name.
 */

/** Queue names. Keep this list small: each queue is one worker pool. */
export const QUEUE_NAMES = {
  /** Webhook delivery processing. */
  githubWebhooks: "github-webhooks",
  /** Repository synchronization (initial, incremental, reconciliation). */
  githubSync: "github-sync",
  /** Deterministic maintenance metrics. */
  repositoryMetrics: "repository-metrics",
  /** Durable notification fan-out and deterministic attention scans. */
  analysis: "analysis",
  notifications: "notifications"
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

export const JOB_NAMES = {
  analyze: "analyze",
  dispatchOutbox: "dispatch-outbox",
  processWebhookDelivery: "process-webhook-delivery",
  initialRepositorySync: "initial-repository-sync",
  incrementalRepositorySync: "incremental-repository-sync",
  reconcileRepository: "reconcile-repository",
  executeGitHubAction: "execute-github-action",
  calculateRepositoryMetrics: "calculate-repository-metrics",
  pruneWebhookPayloads: "prune-webhook-payloads",
  processNotificationEvent: "process-notification-event",
  scanAttention: "scan-attention"
} as const;

export type JobName = (typeof JOB_NAMES)[keyof typeof JOB_NAMES];

/**
 * Builds a stable, deduplication-safe job id.
 *
 * BullMQ rejects custom ids containing `:`, so segments are joined with `-` and
 * every part is restricted to characters BullMQ accepts. The id is derived only
 * from stable identifiers, so the same logical unit of work always maps to the
 * same id.
 */
export const buildJobId = (...parts: (string | number)[]): string =>
  parts
    .map((part) => String(part).replace(/[^A-Za-z0-9_-]/g, "_"))
    .join("-")
    .slice(0, 200);

/** Which queue each job type belongs to. */
export const JOB_QUEUE: Record<JobName, QueueName> = {
  [JOB_NAMES.analyze]: QUEUE_NAMES.analysis,
  [JOB_NAMES.dispatchOutbox]: QUEUE_NAMES.githubWebhooks,
  [JOB_NAMES.processWebhookDelivery]: QUEUE_NAMES.githubWebhooks,
  [JOB_NAMES.initialRepositorySync]: QUEUE_NAMES.githubSync,
  [JOB_NAMES.incrementalRepositorySync]: QUEUE_NAMES.githubSync,
  [JOB_NAMES.reconcileRepository]: QUEUE_NAMES.githubSync,
  [JOB_NAMES.executeGitHubAction]: QUEUE_NAMES.githubSync,
  [JOB_NAMES.calculateRepositoryMetrics]: QUEUE_NAMES.repositoryMetrics,
  [JOB_NAMES.pruneWebhookPayloads]: QUEUE_NAMES.repositoryMetrics,
  [JOB_NAMES.processNotificationEvent]: QUEUE_NAMES.notifications,
  [JOB_NAMES.scanAttention]: QUEUE_NAMES.notifications
};

/**
 * Stable scheduler identifiers. Upserting with the same key updates the
 * existing schedule instead of creating a second one, so restarting the worker
 * can never duplicate a periodic job.
 */
export const SCHEDULER_IDS = {
  outboxDispatch: "outbox-dispatch",
  repositoryReconcile: "repository-reconcile",
  metricsDaily: "metrics-daily",
  payloadRetention: "payload-retention",
  attentionScan: "attention-scan"
} as const;

export const SCHEDULER_INTERVALS = {
  /** Outbox dispatch poll. Short, because it is the latency of every webhook. */
  outboxDispatchMs: 15_000,
  /** Daily metrics run at 02:15 UTC. */
  metricsDailyPattern: "0 15 2 * * *",
  /** Payload retention sweep at 03:45 UTC. */
  payloadRetentionPattern: "0 45 3 * * *",
  /** Attention transition scan every six hours. State diffs prevent repeat noise. */
  attentionScanMs: 6 * 60 * 60 * 1_000
} as const;
