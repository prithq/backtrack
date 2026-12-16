import { env } from "@backtrack/config";
import { prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import {
  calculateRepositoryMetrics,
  persistMetricSnapshot
} from "@backtrack/github";
import type { Job } from "bullmq";
import { JOB_NAMES, parseJobPayload } from "@backtrack/queue";

/**
 * Metrics processors.
 *
 * Deterministic only: these handlers compute counts and averages from persisted
 * rows. No AI, no scoring, no recommendations.
 */

const metricsConfig = (): {
  staleIssueDays: number;
  stalePullRequestDays: number;
  activeContributorDays: number;
} => ({
  staleIssueDays: env.METRICS_STALE_ISSUE_DAYS,
  stalePullRequestDays: env.METRICS_STALE_PULL_REQUEST_DAYS,
  activeContributorDays: env.METRICS_ACTIVE_CONTRIBUTOR_DAYS
});

const toSnapshotDate = (iso: string): Date => {
  // `YYYY-MM-DD` is already a UTC calendar date; pin it to midnight UTC.
  return new Date(`${iso}T00:00:00.000Z`);
};

/**
 * `calculate-repository-metrics`.
 *
 * Two modes:
 *  - payload carries a repositoryId: compute that repository immediately;
 *  - payload is empty (the daily scheduler): enqueue one job per active
 *    repository, so the scheduler itself stays cheap and bounded.
 */
export const runMetricsJob = async (job: Job): Promise<void> => {
  const raw = job.data as Record<string, unknown>;

  if (typeof raw.repositoryId !== "string") {
    await fanOutDailyMetrics();
    return;
  }

  const payload = parseJobPayload(
    JOB_NAMES.calculateRepositoryMetrics,
    job.data
  );
  const snapshotDate = toSnapshotDate(payload.snapshotDate);

  const repository = await prisma.repository.findUnique({
    where: { installation: { verifiedAt: { not: null } }, id: payload.repositoryId },
    select: { id: true, organizationId: true, availability: true }
  });

  if (!repository) {
    logger.warn(
      { repositoryId: payload.repositoryId },
      "Metrics skipped: repository no longer exists"
    );
    return;
  }

  const values = await calculateRepositoryMetrics({
    client: prisma,
    repositoryId: repository.id,
    window: payload.window,
    now: new Date(),
    config: metricsConfig()
  });

  await persistMetricSnapshot({
    client: prisma,
    organizationId: repository.organizationId,
    repositoryId: repository.id,
    snapshotDate,
    window: payload.window,
    values
  });

  logger.debug(
    { repositoryId: repository.id, window: payload.window, ...values },
    "Repository metrics snapshot written"
  );
};

/** Enqueues a metrics job per active repository for today's UTC date. */
const fanOutDailyMetrics = async (): Promise<void> => {
  const now = new Date();
  const snapshotDate = now.toISOString().slice(0, 10);

  const repositories = await prisma.repository.findMany({
    where: { installation: { verifiedAt: { not: null } }, availability: "AVAILABLE" },
    select: { id: true },
    take: 500
  });

  const { buildJobId, enqueue } = await import("@backtrack/queue");

  for (const repository of repositories) {
    await enqueue(
      JOB_NAMES.calculateRepositoryMetrics,
      { repositoryId: repository.id, snapshotDate, window: "30d" },
      { jobId: buildJobId("metrics", repository.id, snapshotDate, "30d") }
    );
  }

  logger.debug(
    { count: repositories.length, snapshotDate },
    "Daily metrics fan-out complete"
  );
};
