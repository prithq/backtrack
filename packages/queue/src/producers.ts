import { Queue, type JobsOptions } from "bullmq";

import { bullConnection } from "./connection.js";
import {
  JOB_NAMES,
  JOB_QUEUE,
  QUEUE_NAMES,
  SCHEDULER_IDS,
  type JobName
} from "./names.js";
import type { JobPayloadMap } from "./payloads.js";

/**
 * Typed queue producers.
 *
 * Producers are kept separate from processors: this module is the only thing
 * that knows how to enqueue, and it is imported by the outbox dispatcher rather
 * than by HTTP handlers. The API never imports this package's producers.
 */

/**
 * Default job options.
 *
 * `attempts` + exponential backoff cover transient GitHub/DB failures. Job
 * retention is bounded so Redis cannot grow without limit; failed jobs are kept
 * longer than successful ones so they stay inspectable.
 */
const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 6,
  backoff: { type: "exponential", delay: 2_000 },
  removeOnComplete: { age: 3_600, count: 1_000 },
  removeOnFail: { age: 7 * 24 * 3_600, count: 5_000 }
};

const queues = new Map<string, Queue>();

const getQueue = (name: string): Queue => {
  const existing = queues.get(name);
  if (existing) {
    return existing;
  }

  const queue = new Queue(name, {
    connection: bullConnection(),
    defaultJobOptions: DEFAULT_JOB_OPTIONS
  });

  queues.set(name, queue);
  return queue;
};

/**
 * Enqueues a job with a caller-supplied stable id.
 *
 * The id is the idempotency key: submitting the same logical unit of work twice
 * is a no-op while the first job still exists. Destination processors are also
 * idempotent, so a job that has already been cleaned up is still safe to
 * re-run.
 */
export const enqueue = async <T extends JobName>(
  jobName: T,
  payload: JobPayloadMap[T],
  options: { jobId?: string; delayMs?: number } = {}
): Promise<void> => {
  const queue = getQueue(JOB_QUEUE[jobName]);

  // BullMQ rejects custom ids containing `:` and other reserved characters.
  // Failing loudly here is better than a swallowed dispatch error later.
  if (options.jobId !== undefined && !/^[A-Za-z0-9_-]+$/.test(options.jobId)) {
    throw new Error(
      `Invalid job id for ${jobName}: only A-Z a-z 0-9 _ - are allowed`
    );
  }

  await queue.add(jobName, payload, {
    jobId: options.jobId,
    delay: options.delayMs
  });
};

/** Registers (or updates) a periodic job with a stable scheduler id. */
export const upsertScheduler = async (
  schedulerId: string,
  repeat: { every?: number; pattern?: string; tz?: string },
  template: { name: JobName; data: unknown }
): Promise<void> => {
  const queue = getQueue(JOB_QUEUE[template.name]);

  await queue.upsertJobScheduler(schedulerId, repeat, {
    name: template.name,
    data: template.data,
    opts: DEFAULT_JOB_OPTIONS
  });
};

/** Removes a scheduler. Used by tests to keep the queue clean. */
export const removeScheduler = async (
  jobName: JobName,
  schedulerId: string
): Promise<void> => {
  await getQueue(JOB_QUEUE[jobName]).removeJobScheduler(schedulerId);
};

export const upsertOutboxScheduler = async (everyMs: number): Promise<void> =>
  upsertScheduler(
    SCHEDULER_IDS.outboxDispatch,
    { every: everyMs },
    { name: JOB_NAMES.dispatchOutbox, data: {} }
  );

export const upsertMetricsScheduler = async (pattern: string): Promise<void> =>
  upsertScheduler(
    SCHEDULER_IDS.metricsDaily,
    { pattern, tz: "UTC" },
    { name: JOB_NAMES.calculateRepositoryMetrics, data: {} }
  );

export const upsertRetentionScheduler = async (pattern: string): Promise<void> =>
  upsertScheduler(
    SCHEDULER_IDS.payloadRetention,
    { pattern, tz: "UTC" },
    { name: JOB_NAMES.pruneWebhookPayloads, data: {} }
  );

export const upsertReconcileScheduler = async (everyMs: number): Promise<void> =>
  upsertScheduler(
    SCHEDULER_IDS.repositoryReconcile,
    { every: everyMs },
    { name: JOB_NAMES.reconcileRepository, data: {} }
  );

export const upsertAttentionScanScheduler = async (everyMs: number): Promise<void> =>
  upsertScheduler(
    SCHEDULER_IDS.attentionScan,
    { every: everyMs },
    { name: JOB_NAMES.scanAttention, data: {} }
  );

/** Closes every producer connection. Called on graceful shutdown. */
export const closeProducers = async (): Promise<void> => {
  const open = [...queues.values()];
  queues.clear();
  await Promise.all(open.map((queue) => queue.close()));
};

export { QUEUE_NAMES, JOB_NAMES, JOB_QUEUE, SCHEDULER_IDS };
