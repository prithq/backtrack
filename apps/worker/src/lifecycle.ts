import { logger } from "@backtrack/logger";
import { env } from "@backtrack/config";
import { processAnalysis } from "./analysis.js";
import { JOB_NAMES, QUEUE_NAMES, parseJobPayload } from "@backtrack/queue";
import { Worker, type Job } from "bullmq";

import { createRedisConnection } from "@backtrack/queue";

import {
  dispatchOutboxJob,
  processWebhookDeliveryJob
} from "./processors/webhook.processor.js";
import {
  incrementalSyncJob,
  initialSyncJob,
  reconcileJob
} from "./processors/sync.processor.js";
import { runMetricsJob } from "./processors/metrics.processor.js";
import { runActionJob } from "./processors/actions.processor.js";
import { pruneWebhookPayloadsJob } from "./processors/webhook.processor.js";
import {
  processNotificationEventJob,
  scanAttentionJob
} from "./processors/notifications.processor.js";

/**
 * Worker lifecycle.
 *
 * One BullMQ `Worker` per queue, each with its own Redis connection (workers
 * issue blocking commands and cannot share a client). Concurrency is bounded so
 * GitHub calls stay within rate limits.
 */

export interface WorkerRuntime {
  /** Stops accepting jobs, waits for in-flight work, then closes connections. */
  shutdown: (timeoutMs?: number) => Promise<void>;
}

const processors: Record<string, (job: Job) => Promise<void>> = {
  [JOB_NAMES.dispatchOutbox]: dispatchOutboxJob,
  [JOB_NAMES.processWebhookDelivery]: processWebhookDeliveryJob,
  [JOB_NAMES.initialRepositorySync]: initialSyncJob,
  [JOB_NAMES.incrementalRepositorySync]: incrementalSyncJob,
  [JOB_NAMES.reconcileRepository]: reconcileJob,
  [JOB_NAMES.executeGitHubAction]: runActionJob,
  [JOB_NAMES.calculateRepositoryMetrics]: runMetricsJob,
  [JOB_NAMES.pruneWebhookPayloads]: pruneWebhookPayloadsJob,
  [JOB_NAMES.processNotificationEvent]: processNotificationEventJob,
  [JOB_NAMES.scanAttention]: scanAttentionJob
};

const queueConcurrency: Record<string, number> = {
  // Webhook work is database-bound and idempotent: a modest pool is plenty.
  [QUEUE_NAMES.githubWebhooks]: 5,
  // Sync is network-bound; keep it low so GitHub rate limits are respected.
  [QUEUE_NAMES.githubSync]: 2,
  [QUEUE_NAMES.repositoryMetrics]: 2,
  // Notification fan-out is database-bound and idempotent; keep latency low
  // without competing with long synchronization work.
  [QUEUE_NAMES.notifications]: 4
};

const createWorker = (queueName: string, concurrency: number): Worker => {
  const connection = createRedisConnection(`worker:${queueName}`);
  const worker = new Worker(
    queueName,
    async (job) => {
      if (queueName === QUEUE_NAMES.analysis) {
        if (job.name !== JOB_NAMES.analyze) throw new Error("Invalid analysis job");
        // Provider retries get fresh outbox jobs. A BullMQ retry here
        // follows a processor error and may already have spent the reservation.
        await processAnalysis(parseJobPayload(JOB_NAMES.analyze, job.data), {
          transportRetry: job.attemptsMade > 0
        });
        return;
      }
      const processor = processors[job.name];

      if (!processor) {
        // An unknown job name is a permanent configuration error, not something
        // to retry: log it and let the job fail visibly.
        throw new Error(`No processor registered for job "${job.name}"`);
      }

      await processor(job);
    },
    {
      connection,
      concurrency,
      // Long GitHub synchronizations need a longer lock than the default.
      lockDuration: 120_000,
      stalledInterval: 30_000
    }
  );

  if (queueName === QUEUE_NAMES.analysis) worker.once("closed", () => connection.disconnect());

  worker.on("failed", (job, error) => {
    logger.error(
      {
        queue: queueName,
        jobName: job?.name,
        jobId: job?.id,
        attemptsMade: job?.attemptsMade,
        // Message only: provider errors never include payloads or headers.
        err: { message: error.message }
      },
      "Job failed"
    );
  });

  worker.on("error", (error) => {
    logger.error({ queue: queueName, err: { message: error.message } }, "Worker error");
  });

  return worker;
};

export const startAnalysisWorker = () =>
  createWorker(QUEUE_NAMES.analysis, env.AI_CONCURRENCY);

export const startWorkers = (): WorkerRuntime => {
  const workers = [
    ...(env.AI_PROVIDER === "disabled" ? [] : [startAnalysisWorker()]),
    createWorker(QUEUE_NAMES.githubWebhooks, queueConcurrency[QUEUE_NAMES.githubWebhooks]),
    createWorker(QUEUE_NAMES.githubSync, queueConcurrency[QUEUE_NAMES.githubSync]),
    createWorker(
      QUEUE_NAMES.repositoryMetrics,
      queueConcurrency[QUEUE_NAMES.repositoryMetrics]
    ),
    createWorker(
      QUEUE_NAMES.notifications,
      queueConcurrency[QUEUE_NAMES.notifications]
    )
  ];

  logger.info(
    { queues: workers.map((worker) => worker.name) },
    "BullMQ workers started"
  );

  return {
    shutdown: async (timeoutMs = 30_000) => {
      logger.info("Closing BullMQ workers");

      // `close()` waits for active jobs; the timeout is a safety net so a hung
      // GitHub call cannot block deployment forever.
      await Promise.race([
        Promise.all(workers.map((worker) => worker.close())),
        new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            logger.warn(
              { timeoutMs },
              "Worker shutdown timed out; abandoning in-flight jobs to the stalled queue"
            );
            resolve();
          }, timeoutMs);
          timer.unref();
        })
      ]);

      logger.info("BullMQ workers closed");
    }
  };
};
