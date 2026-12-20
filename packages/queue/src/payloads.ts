import { z } from "zod";

/**
 * Job payload schemas.
 *
 * Payloads carry database identifiers only: never GitHub payloads, tokens,
 * credentials, or anything large. A worker that receives a job re-reads the
 * authoritative row from PostgreSQL, so a stale or oversized queue message can
 * never become the source of truth.
 */

/** CUID-ish identifier: opaque, bounded, non-empty. */
const idSchema = z.string().min(1).max(128);

export const dispatchOutboxPayloadSchema = z.object({
  /**
   * Optional hint: dispatch a single outbox row immediately. When omitted the
   * dispatcher sweeps every due PENDING row, so a lost hint cannot lose work.
   */
  outboxEventId: idSchema.optional()
});

export const processWebhookDeliveryPayloadSchema = z.object({
  webhookDeliveryId: idSchema
});

export const initialRepositorySyncPayloadSchema = z.object({
  repositoryId: idSchema,
  syncRunId: idSchema
});

export const incrementalRepositorySyncPayloadSchema = z.object({
  repositoryId: idSchema,
  syncRunId: idSchema
});

export const reconcileRepositoryPayloadSchema = z.object({
  repositoryId: idSchema,
  syncRunId: idSchema
});

export const executeGitHubActionPayloadSchema = z.object({
  actionId: idSchema
});

export const calculateRepositoryMetricsPayloadSchema = z.object({
  repositoryId: idSchema,
  /**
   * Snapshot date in ISO `YYYY-MM-DD` form. Fixed by the producer so a retry
   * writes the same snapshot row instead of drifting to a new day.
   */
  snapshotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Metric window definition, e.g. "30d". */
  window: z.string().min(1).max(16).default("30d")
});

export const pruneWebhookPayloadsPayloadSchema = z.object({});

export const processNotificationEventPayloadSchema = z.object({
  /** The durable outbox row whose payload is the notification event. */
  outboxEventId: idSchema
});

export const scanAttentionPayloadSchema = z.object({
  /** Optional single-repository scan, used by tests and manual recovery. */
  repositoryId: idSchema.optional()
});

export type DispatchOutboxPayload = z.infer<typeof dispatchOutboxPayloadSchema>;
export type ProcessWebhookDeliveryPayload = z.infer<
  typeof processWebhookDeliveryPayloadSchema
>;
export type InitialRepositorySyncPayload = z.infer<
  typeof initialRepositorySyncPayloadSchema
>;
export type IncrementalRepositorySyncPayload = z.infer<
  typeof incrementalRepositorySyncPayloadSchema
>;
export type ReconcileRepositoryPayload = z.infer<
  typeof reconcileRepositoryPayloadSchema
>;
export type ExecuteGitHubActionPayload = z.infer<
  typeof executeGitHubActionPayloadSchema
>;
export type CalculateRepositoryMetricsPayload = z.infer<
  typeof calculateRepositoryMetricsPayloadSchema
>;
export type PruneWebhookPayloadsPayload = z.infer<
  typeof pruneWebhookPayloadsPayloadSchema
>;
export type ProcessNotificationEventPayload = z.infer<
  typeof processNotificationEventPayloadSchema
>;
export type ScanAttentionPayload = z.infer<typeof scanAttentionPayloadSchema>;

/**
 * Declarative map from job name to payload type. Processors use this so a
 * mismatched payload fails loudly at the queue boundary rather than deep inside
 * a database write.
 */
export interface JobPayloadMap {
  analyze: { analysisId: string; attempt: number };
  "dispatch-outbox": DispatchOutboxPayload;
  "process-webhook-delivery": ProcessWebhookDeliveryPayload;
  "initial-repository-sync": InitialRepositorySyncPayload;
  "incremental-repository-sync": IncrementalRepositorySyncPayload;
  "reconcile-repository": ReconcileRepositoryPayload;
  "execute-github-action": ExecuteGitHubActionPayload;
  "calculate-repository-metrics": CalculateRepositoryMetricsPayload;
  "prune-webhook-payloads": PruneWebhookPayloadsPayload;
  "process-notification-event": ProcessNotificationEventPayload;
  "scan-attention": ScanAttentionPayload;
}

/** Parses a raw job payload, throwing a readable error on mismatch. */
export const parseJobPayload = <T extends keyof JobPayloadMap>(
  jobName: T,
  raw: unknown
): JobPayloadMap[T] => {
  const schema = PAYLOAD_SCHEMAS[jobName];
  const result = schema.safeParse(raw);

  if (!result.success) {
    const summary = result.error.issues
      .map((issue) => `${issue.path.join(".") || "payload"}: ${issue.message}`)
      .join("; ");

    throw new Error(`Invalid ${jobName} payload: ${summary}`);
  }

  return result.data as JobPayloadMap[T];
};

const PAYLOAD_SCHEMAS: {
  [K in keyof JobPayloadMap]: z.ZodType<JobPayloadMap[K]>;
} = {
  analyze: z.strictObject({ analysisId: z.string().min(1).max(128), attempt: z.number().int().min(1).max(4) }),
  "dispatch-outbox": dispatchOutboxPayloadSchema,
  "process-webhook-delivery": processWebhookDeliveryPayloadSchema,
  "initial-repository-sync": initialRepositorySyncPayloadSchema,
  "incremental-repository-sync": incrementalRepositorySyncPayloadSchema,
  "reconcile-repository": reconcileRepositoryPayloadSchema,
  "execute-github-action": executeGitHubActionPayloadSchema,
  "calculate-repository-metrics": calculateRepositoryMetricsPayloadSchema,
  "prune-webhook-payloads": pruneWebhookPayloadsPayloadSchema,
  "process-notification-event": processNotificationEventPayloadSchema,
  "scan-attention": scanAttentionPayloadSchema
};
