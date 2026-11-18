import { prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import { env } from "@backtrack/config";
import {
  getInstallationOctokitForApp,
  runRepositorySync,
  type SyncRepositoryRef
} from "@backtrack/github";
import type { Job } from "bullmq";
import {
  buildJobId,
  enqueue as enqueueJob,
  JOB_NAMES,
  parseJobPayload,
  type IncrementalRepositorySyncPayload,
  type InitialRepositorySyncPayload,
  type ReconcileRepositoryPayload
} from "@backtrack/queue";

/**
 * Sync processors.
 *
 * One handler serves initial, incremental and reconciliation runs because the
 * phase machinery is identical; the sync type only decides the window and the
 * `SyncRun.type`. Checkpoints advance only after a phase succeeds, so a failed
 * run never skips data.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;
const HOUR_MS = 60 * 60 * 1_000;

interface RunContext {
  syncRunId: string;
  repositoryId: string;
  type: "INITIAL" | "INCREMENTAL" | "RECONCILIATION" | "MANUAL";
  since: Date | null;
}

const loadRepositoryRef = async (
  repositoryId: string
): Promise<SyncRepositoryRef | null> => {
  const repository = await prisma.repository.findUnique({
    where: { id: repositoryId },
    select: {
      id: true,
      organizationId: true,
      installationId: true,
      fullName: true,
      ownerLogin: true,
      name: true,
      availability: true,
      installation: {
        select: { githubInstallationId: true, status: true, deletedAt: true }
      }
    }
  });

  if (!repository) {
    return null;
  }

  return {
    id: repository.id,
    organizationId: repository.organizationId,
    installationId: repository.installationId,
    githubInstallationId: repository.installation.githubInstallationId,
    fullName: repository.fullName,
    ownerLogin: repository.ownerLogin,
    name: repository.name,
    availability: repository.availability,
    installationStatus: repository.installation.status,
    installationDeletedAt: repository.installation.deletedAt
  };
};

const execute = async (context: RunContext): Promise<void> => {
  const repository = await loadRepositoryRef(context.repositoryId);

  if (!repository) {
    logger.warn(
      { repositoryId: context.repositoryId },
      "Sync skipped: repository no longer exists"
    );
    return;
  }

  // A removed or suspended repository, or one whose installation is no longer
  // active, must not be synchronized further.
  const installationInactive =
    repository.installationStatus !== undefined &&
    repository.installationStatus !== "ACTIVE";
  const installationRemoved = repository.installationDeletedAt != null;

  if (
    repository.availability !== "AVAILABLE" ||
    installationInactive ||
    installationRemoved
  ) {
    const reason = installationRemoved
      ? "installation was removed"
      : installationInactive
        ? "installation is suspended"
        : "repository is no longer available through its installation";

    await prisma.syncRun.update({
      where: { id: context.syncRunId },
      data: {
        status: "CANCELLED",
        completedAt: new Date(),
        error: reason
      }
    });

    logger.info(
      { repositoryId: repository.id, reason },
      "Sync cancelled: repository is unavailable"
    );
    return;
  }

  if (!getInstallationOctokitForApp) {
    throw new Error("GitHub client factory is unavailable");
  }

  const startedAt = new Date();

  await prisma.syncRun.update({
    where: { id: context.syncRunId },
    data: {
      status: "RUNNING",
      startedAt,
      phase: "ISSUES",
      error: null
    }
  });

  const phaseToField: Record<string, keyof typeof counters> = {
    ISSUES: "issuesSynced",
    PULL_REQUESTS: "pullRequestsSynced",
    ISSUE_COMMENTS: "commentsSynced",
    REVIEWS: "reviewsSynced",
    COMMITS: "commitsSynced"
  };

  const counters = {
    issuesSynced: 0,
    pullRequestsSynced: 0,
    commentsSynced: 0,
    reviewsSynced: 0,
    reviewCommentsSynced: 0,
    commitsSynced: 0
  };

  try {
    const progress = await runRepositorySync({
      deps: {
        client: prisma,
        getInstallationOctokit: getInstallationOctokitForApp
      },
      repository,
      syncRunId: context.syncRunId,
      since: context.since,
      branch: null,
      onPhaseComplete: async (phase, progressSoFar) => {
        const field = phaseToField[phase];

        if (field && progressSoFar.issues !== undefined) {
          counters.issuesSynced = progressSoFar.issues ?? counters.issuesSynced;
          counters.pullRequestsSynced =
            progressSoFar.pullRequests ?? counters.pullRequestsSynced;
          counters.commentsSynced =
            progressSoFar.comments ?? counters.commentsSynced;
          counters.reviewsSynced =
            progressSoFar.reviews ?? counters.reviewsSynced;
          counters.reviewCommentsSynced =
            progressSoFar.reviewComments ?? counters.reviewCommentsSynced;
          counters.commitsSynced =
            progressSoFar.commits ?? counters.commitsSynced;
        }

        await prisma.syncRun.update({
          where: { id: context.syncRunId },
          data: {
            phase: mapProgressToPhase(phase),
            ...counters,
            lastSuccessfulCheckpoint: new Date()
          }
        });
      }
    });

    const completedAt = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.syncRun.update({
        where: { id: context.syncRunId },
        data: {
          status: "COMPLETED",
          phase: "DONE",
          completedAt,
          lastSuccessfulCheckpoint: completedAt,
          ...counters,
          commitsSynced: progress.commits ?? counters.commitsSynced
        }
      });

      // The repository's own checkpoint only moves after a fully successful run,
      // so a failed run can never skip data during reconciliation.
      await tx.repository.update({
        where: { id: repository.id },
        data: {
          lastSuccessfulSyncAt: completedAt,
          syncCheckpointAt: completedAt
        }
      });
    });

    logger.info(
      {
        repositoryId: repository.id,
        syncRunId: context.syncRunId,
        type: context.type,
        ...counters
      },
      "Repository sync completed"
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";

    await prisma.syncRun.update({
      where: { id: context.syncRunId },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        // Sanitized: never a stack trace or an upstream payload.
        error: message.slice(0, 1_000)
      }
    });

    logger.error(
      { repositoryId: repository.id, syncRunId: context.syncRunId, err: { message } },
      "Repository sync failed"
    );

    throw error;
  }
};

const mapProgressToPhase = (phase: string): "ISSUES" | "PULL_REQUESTS" | "ISSUE_COMMENTS" | "REVIEWS" | "COMMITS" => {
  switch (phase) {
    case "PULL_REQUESTS":
      return "PULL_REQUESTS";
    case "ISSUE_COMMENTS":
      return "ISSUE_COMMENTS";
    case "REVIEWS":
      return "REVIEWS";
    case "COMMITS":
      return "COMMITS";
    default:
      return "ISSUES";
  }
};

/** `initial-repository-sync` */
export const initialSyncJob = async (job: Job): Promise<void> => {
  const payload = parseJobPayload(
    JOB_NAMES.initialRepositorySync,
    job.data
  ) satisfies InitialRepositorySyncPayload;

  await execute({
    syncRunId: payload.syncRunId,
    repositoryId: payload.repositoryId,
    type: "INITIAL",
    since: new Date(Date.now() - env.GITHUB_SYNC_WINDOW_DAYS * DAY_MS)
  });
};

/** `incremental-repository-sync` */
export const incrementalSyncJob = async (job: Job): Promise<void> => {
  const payload = parseJobPayload(
    JOB_NAMES.incrementalRepositorySync,
    job.data
  ) satisfies IncrementalRepositorySyncPayload;

  const repository = await prisma.repository.findUnique({
    where: { id: payload.repositoryId },
    select: { syncCheckpointAt: true, lastSuccessfulSyncAt: true }
  });

  const base =
    repository?.syncCheckpointAt ?? repository?.lastSuccessfulSyncAt ?? null;

  // Overlap protects against clock skew and late deliveries. A repository with
  // no checkpoint falls back to the full history window.
  const since = base
    ? new Date(base.getTime() - env.GITHUB_SYNC_OVERLAP_HOURS * HOUR_MS)
    : new Date(Date.now() - env.GITHUB_SYNC_WINDOW_DAYS * DAY_MS);

  await execute({
    syncRunId: payload.syncRunId,
    repositoryId: payload.repositoryId,
    type: "INCREMENTAL",
    since
  });
};

/** `reconcile-repository` */
export const reconcileJob = async (job: Job): Promise<void> => {
  // The periodic scheduler enqueues a discovery job without a repository id;
  // it fans out bounded per-repository jobs.
  const raw = job.data as Record<string, unknown>;

  if (typeof raw.repositoryId !== "string" || typeof raw.syncRunId !== "string") {
    await fanOutReconciliation();
    return;
  }

  const payload = parseJobPayload(
    JOB_NAMES.reconcileRepository,
    job.data
  ) satisfies ReconcileRepositoryPayload;

  const repository = await prisma.repository.findUnique({
    where: { id: payload.repositoryId },
    select: { syncCheckpointAt: true }
  });

  const since = repository?.syncCheckpointAt
    ? new Date(
        repository.syncCheckpointAt.getTime() -
          env.GITHUB_SYNC_OVERLAP_HOURS * HOUR_MS
      )
    : new Date(Date.now() - env.GITHUB_SYNC_WINDOW_DAYS * DAY_MS);

  await execute({
    syncRunId: payload.syncRunId,
    repositoryId: payload.repositoryId,
    type: "RECONCILIATION",
    since
  });
};

/**
 * Finds active repositories that are due for reconciliation and enqueues one
 * job each.
 *
 * Fairness is keyed on `reconcileAttemptedAt`, which is stamped when the job is
 * enqueued rather than when it succeeds. A repository that keeps failing
 * therefore moves behind repositories that have not been attempted yet, instead
 * of permanently occupying the first page ordered by an unchanged checkpoint.
 *
 * The transaction selects and stamps the same rows, so two overlapping sweeps
 * cannot both enqueue the same batch.
 */
type EnqueueFn = typeof enqueueJob;

export const fanOutReconciliation = async (options: {
  enqueue?: EnqueueFn;
} = {}): Promise<string[]> => {
  const dueBefore = new Date(
    Date.now() - env.GITHUB_RECONCILE_INTERVAL_HOURS * HOUR_MS
  );
  const attemptedAt = new Date();
  const enqueueJobFn = options.enqueue ?? enqueueJob;

  const repositories = await prisma.$transaction(async (tx) => {
    const candidates = await tx.repository.findMany({
      where: {
        availability: "AVAILABLE",
        isActive: true,
        AND: [
          {
            OR: [
              { syncCheckpointAt: null },
              { syncCheckpointAt: { lt: dueBefore } }
            ]
          },
          {
            OR: [
              { reconcileAttemptedAt: null },
              { reconcileAttemptedAt: { lt: dueBefore } }
            ]
          }
        ]
      },
      orderBy: [
        { reconcileAttemptedAt: { sort: "asc", nulls: "first" } },
        { syncCheckpointAt: { sort: "asc", nulls: "first" } }
      ],
      take: env.GITHUB_RECONCILE_BATCH_SIZE,
      select: { id: true, organizationId: true }
    });

    if (candidates.length > 0) {
      await tx.repository.updateMany({
        where: { id: { in: candidates.map((repository) => repository.id) } },
        data: { reconcileAttemptedAt: attemptedAt }
      });
    }

    return candidates;
  });

  for (const repository of repositories) {
    const syncRun = await prisma.syncRun.create({
      data: {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        type: "RECONCILIATION",
        status: "PENDING"
      },
      select: { id: true }
    });

    await enqueueJobFn(
      JOB_NAMES.reconcileRepository,
      { repositoryId: repository.id, syncRunId: syncRun.id },
      { jobId: buildJobId("reconcile", syncRun.id) }
    );
  }

  logger.debug(
    { count: repositories.length },
    "Reconciliation fan-out complete"
  );

  return repositories.map((repository) => repository.id);
};
