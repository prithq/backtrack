import { prisma, type Prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import { env } from "@backtrack/config";
import {
  getInstallationOctokitForApp,
  OUTBOX_EVENT_TYPES,
  RepositorySyncInactiveError,
  runRepositorySync,
  type SyncRepositoryRef
} from "@backtrack/github";
import type { Job } from "bullmq";
import {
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

/**
 * Injectable seams for tests. Production callers use the singleton Prisma
 * client and the real GitHub App client factory.
 */
export interface SyncExecutionDeps {
  client?: typeof prisma;
  getInstallationOctokit?: typeof getInstallationOctokitForApp;
  now?: () => Date;
}

const loadRepositoryRef = async (
  repositoryId: string,
  client: typeof prisma = prisma
): Promise<SyncRepositoryRef | null> => {
  const repository = await client.repository.findUnique({
    where: { installation: { verifiedAt: { not: null } }, id: repositoryId },
    select: {
      id: true,
      organizationId: true,
      installationId: true,
      fullName: true,
      ownerLogin: true,
      name: true,
      availability: true,
      isArchived: true,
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
    isArchived: repository.isArchived,
    installationStatus: repository.installation.status,
    installationDeletedAt: repository.installation.deletedAt
  };
};

/**
 * Loads the repository and proves it is still eligible for domain writes.
 * Throws `RepositorySyncInactiveError`, which the executor maps to CANCELLED.
 */
const assertRepositoryActive = async (
  repositoryId: string,
  client: typeof prisma = prisma
): Promise<SyncRepositoryRef> => {
  const repository = await loadRepositoryRef(repositoryId, client);

  if (!repository) {
    throw new RepositorySyncInactiveError("installation was removed or verification is unavailable");
  }

  if (repository.installationDeletedAt != null) {
    throw new RepositorySyncInactiveError("installation was removed");
  }

  if (repository.installationStatus !== "ACTIVE") {
    throw new RepositorySyncInactiveError("installation is suspended");
  }

  if (repository.availability !== "AVAILABLE") {
    throw new RepositorySyncInactiveError(
      "repository is no longer available through its installation"
    );
  }

  if (repository.isArchived) {
    throw new RepositorySyncInactiveError("repository is archived");
  }

  return repository;
};

const cancelSyncRun = async (
  syncRunId: string,
  reason: string,
  client: typeof prisma = prisma
): Promise<void> => {
  await client.syncRun.updateMany({
    where: {
      id: syncRunId,
      status: { in: ["PENDING", "RUNNING"] }
    },
    data: {
      status: "CANCELLED",
      completedAt: new Date(),
      error: reason.slice(0, 1_000),
      activeReconciliationKey: null
    }
  });
};

const execute = async (
  context: RunContext,
  deps: SyncExecutionDeps = {}
): Promise<void> => {
  const client = deps.client ?? prisma;
  const getInstallationOctokit =
    deps.getInstallationOctokit ?? getInstallationOctokitForApp;

  const run = await client.syncRun.findUnique({
    where: { id: context.syncRunId, repositoryId: context.repositoryId, repository: { installation: { verifiedAt: { not: null } } } },
    select: { status: true }
  });

  if (!run) {
    logger.warn(
      { syncRunId: context.syncRunId },
      "Sync skipped: run no longer exists"
    );
    return;
  }

  // A stale queue message or a run recovered by the reconciliation sweep must
  // never be resurrected into RUNNING/COMPLETED.
  if (run.status !== "PENDING" && run.status !== "RUNNING") {
    logger.info(
      { syncRunId: context.syncRunId, status: run.status },
      "Sync skipped: run is already terminal"
    );
    return;
  }

  let repository: SyncRepositoryRef;

  try {
    repository = await assertRepositoryActive(context.repositoryId, client);
  } catch (error) {
    if (error instanceof RepositorySyncInactiveError) {
      await cancelSyncRun(context.syncRunId, error.reason, client);
      logger.info(
        { repositoryId: context.repositoryId, reason: error.reason },
        "Sync cancelled: repository is unavailable"
      );
      return;
    }

    throw error;
  }

  if (!getInstallationOctokit) {
    throw new Error("GitHub client factory is unavailable");
  }

  const startedAt = new Date();

  const started = await client.syncRun.updateMany({
    where: {
      id: context.syncRunId,
      status: { in: ["PENDING", "RUNNING"] }
    },
    data: {
      status: "RUNNING",
      startedAt,
      phase: "ISSUES",
      error: null
    }
  });

  if (started.count !== 1) {
    logger.info(
      { syncRunId: context.syncRunId },
      "Sync skipped: run was cancelled before it started"
    );
    return;
  }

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
        client,
        getInstallationOctokit,
        ...(deps.now ? { now: deps.now } : {})
      },
      repository,
      syncRunId: context.syncRunId,
      since: context.since,
      branch: null,
      ensureActive: async () => {
        await assertRepositoryActive(repository.id, client);
      },
      onPhaseComplete: async (phase, progressSoFar) => {
        // Re-check lifecycle before recording phase progress. If the
        // installation disappeared during the phase, this aborts the run before
        // the next phase performs any domain write.
        await assertRepositoryActive(repository.id, client);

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

        const updated = await client.syncRun.updateMany({
          where: { id: context.syncRunId, status: "RUNNING" },
          data: {
            phase: mapProgressToPhase(phase),
            ...counters,
            lastSuccessfulCheckpoint: new Date()
          }
        });

        if (updated.count !== 1) {
          throw new RepositorySyncInactiveError(
            "sync run is no longer active"
          );
        }
      }
    });

    // Final lifecycle check before advancing the repository checkpoint. A
    // removal during the commit phase must not produce a successful run.
    await assertRepositoryActive(repository.id, client);

    const completedAt = new Date();

    await client.$transaction(async (tx) => {
      // Conditional on RUNNING so a concurrent stale-run recovery or lifecycle
      // cancellation cannot be overwritten by a late success.
      const completed = await tx.syncRun.updateMany({
        where: { id: context.syncRunId, status: "RUNNING" },
        data: {
          status: "COMPLETED",
          phase: "DONE",
          completedAt,
          lastSuccessfulCheckpoint: completedAt,
          activeReconciliationKey: null,
          ...counters,
          commitsSynced: progress.commits ?? counters.commitsSynced
        }
      });

      if (completed.count !== 1) {
        throw new RepositorySyncInactiveError(
          "sync run is no longer active"
        );
      }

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
        ...counters,
        failedReviews: progress.failedReviews ?? 0
      },
      "Repository sync completed"
    );
  } catch (error) {
    if (error instanceof RepositorySyncInactiveError) {
      await cancelSyncRun(context.syncRunId, error.reason, client);
      logger.info(
        {
          repositoryId: repository.id,
          syncRunId: context.syncRunId,
          reason: error.reason
        },
        "Sync cancelled: repository became unavailable during the run"
      );
      return;
    }

    const message = error instanceof Error ? error.message : "unknown error";

    await client.syncRun.updateMany({
      where: {
        id: context.syncRunId,
        status: { in: ["PENDING", "RUNNING"] }
      },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        activeReconciliationKey: null,
        // Sanitized: never a stack trace or an upstream payload.
        error: message.slice(0, 1_000)
      }
    });

    logger.error(
      {
        repositoryId: repository.id,
        syncRunId: context.syncRunId,
        err: { message }
      },
      "Repository sync failed"
    );

    throw error;
  }
};

/**
 * Exported for integration tests so the executor can run with an injected
 * GitHub client while still exercising the real lifecycle, checkpoint and
 * outbox-backed scheduling logic.
 */
export const processSyncRun = execute;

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
    where: { installation: { verifiedAt: { not: null } }, id: payload.repositoryId },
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
    where: { installation: { verifiedAt: { not: null } }, id: payload.repositoryId },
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

export interface StaleReconciliationRecoveryOptions {
  now?: Date;
  staleAfterMs?: number;
  client?: typeof prisma;
}

/**
 * Recovers reconciliation runs whose durable intent is gone or whose worker
 * died. Recovery is deliberately narrow:
 *
 *  - a PENDING run with no outbox intent, or a terminally FAILED intent, is
 *    failed immediately (there is nothing left to publish);
 *  - a PENDING run whose intent is PUBLISHED but which has not progressed for
 *    `GITHUB_RECONCILE_STALE_RUN_HOURS` is failed, so a lost queue job cannot
 *    block the repository forever;
 *  - a RUNNING run with no progress for the same window is failed (the worker
 *    crashed). A PENDING run whose outbox is still PENDING is left alone: the
 *    dispatcher owns a durable retry and will publish it.
 *
 * Failing a run clears `activeReconciliationKey`, allowing the next sweep to
 * schedule the repository again.
 */
export const recoverStaleReconciliationRuns = async (
  options: StaleReconciliationRecoveryOptions = {}
): Promise<number> => {
  const client = options.client ?? prisma;
  const now = options.now ?? new Date();
  const staleAfterMs =
    options.staleAfterMs ?? env.GITHUB_RECONCILE_STALE_RUN_HOURS * HOUR_MS;
  const staleBefore = new Date(now.getTime() - staleAfterMs);

  const runs = await client.syncRun.findMany({
    where: {
      repository: { installation: { verifiedAt: { not: null } } },
      type: "RECONCILIATION",
      status: { in: ["PENDING", "RUNNING"] },
      activeReconciliationKey: { not: null }
    },
    orderBy: { updatedAt: "asc" },
    take: 100,
    select: {
      id: true,
      status: true,
      updatedAt: true,
      activeReconciliationKey: true
    }
  });

  let recovered = 0;

  for (const run of runs) {
    let reason: string | null = null;

    if (run.status === "RUNNING") {
      if (run.updatedAt < staleBefore) {
        reason = "stale RUNNING reconciliation run recovered";
      }
    } else {
      const outbox = await client.outboxEvent.findUnique({
        where: { dedupeKey: `reconcile:${run.id}` },
        select: { status: true, createdAt: true }
      });

      if (!outbox) {
        reason = "reconciliation run has no durable dispatch intent";
      } else if (outbox.status === "FAILED") {
        reason = "reconciliation dispatch intent failed permanently";
      } else if (
        outbox.status === "PUBLISHED" &&
        run.updatedAt < staleBefore
      ) {
        reason = "stale PENDING reconciliation run recovered";
      }
    }

    if (!reason) {
      continue;
    }

    const result = await client.syncRun.updateMany({
      where: {
        id: run.id,
        status: run.status,
        activeReconciliationKey: run.activeReconciliationKey
      },
      data: {
        status: "FAILED",
        completedAt: now,
        error: reason,
        activeReconciliationKey: null
      }
    });

    if (result.count === 1) {
      recovered += 1;
      logger.warn(
        { syncRunId: run.id, reason },
        "Recovered stale reconciliation run"
      );
    }
  }

  return recovered;
};

/**
 * Atomically claims eligible repositories and commits, for each one, both the
 * `SyncRun` and a durable outbox intent in the same transaction.
 *
 * Why this shape:
 *  - the conditional `repository.updateMany` is the claim. PostgreSQL
 *    re-evaluates the predicate after a concurrent transaction commits, so two
 *    workers cannot both stamp the same row even when they selected it;
 *  - each repository is its own transaction, so a failure for one candidate
 *    cannot abort scheduling for the rest;
 *  - the unique `SyncRun.activeReconciliationKey` is defence in depth;
 *  - no Redis write happens here. The outbox dispatcher publishes the job, and
 *    a crash between commit and publication is recovered by re-claiming the
 *    durable row.
 *
 * Fairness is keyed on `reconcileAttemptedAt`, stamped as part of the claim. A
 * repository that keeps failing therefore moves behind repositories that have
 * not been attempted yet.
 */
export const fanOutReconciliation = async (options: {
  client?: typeof prisma;
} = {}): Promise<string[]> => {
  const client = options.client ?? prisma;

  await recoverStaleReconciliationRuns({ client });

  const dueBefore = new Date(
    Date.now() - env.GITHUB_RECONCILE_INTERVAL_HOURS * HOUR_MS
  );
  const attemptedAt = new Date();
  const batchSize = env.GITHUB_RECONCILE_BATCH_SIZE;

  const dueWhere: Prisma.RepositoryWhereInput = {
    availability: "AVAILABLE",
    isActive: true,
    isArchived: false,
    // A late `installation_repositories.added` can restore availability while
    // the installation is still terminal; never schedule it for domain writes.
    installation: {
      verifiedAt: { not: null },
      status: "ACTIVE",
      deletedAt: null
    },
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
    ],
    syncRuns: {
      none: {
        type: "RECONCILIATION" as const,
        status: { in: ["PENDING", "RUNNING"] }
      }
    }
  };

  // Select more candidates than the batch, because a concurrent sweep may win
  // some claims. The successful-claim count is still bounded by batchSize.
  const candidates = await client.repository.findMany({
    where: dueWhere,
    orderBy: [
      { reconcileAttemptedAt: { sort: "asc", nulls: "first" } },
      { syncCheckpointAt: { sort: "asc", nulls: "first" } },
      { id: "asc" }
    ],
    take: batchSize * 2,
    select: { id: true, organizationId: true }
  });

  const scheduled: string[] = [];

  for (const candidate of candidates) {
    if (scheduled.length >= batchSize) {
      break;
    }

    try {
      const claimed = await client.$transaction(async (tx) => {
        // Atomic claim. The predicate is re-checked under the row lock, so a
        // second worker that selected the same candidate updates zero rows.
        const claimedRepository = await tx.repository.updateMany({
          where: { id: candidate.id, ...dueWhere },
          data: { reconcileAttemptedAt: attemptedAt }
        });

        if (claimedRepository.count !== 1) {
          return null;
        }

        const syncRun = await tx.syncRun.create({
          data: {
            organizationId: candidate.organizationId,
            repositoryId: candidate.id,
            type: "RECONCILIATION",
            status: "PENDING",
            activeReconciliationKey: candidate.id
          },
          select: { id: true }
        });

        await tx.outboxEvent.create({
          data: {
            eventType: OUTBOX_EVENT_TYPES.requestReconciliation,
            dedupeKey: `reconcile:${syncRun.id}`,
            payload: {
              repositoryId: candidate.id,
              syncRunId: syncRun.id
            },
            status: "PENDING",
            availableAt: new Date()
          },
          select: { id: true }
        });

        return syncRun.id;
      });

      if (claimed) {
        scheduled.push(candidate.id);
      }
    } catch (error) {
      // One repository's failure must not abort scheduling for later ones. The
      // transaction also rolled back the attempt stamp, so the repository
      // remains eligible for a future sweep.
      logger.error(
        {
          repositoryId: candidate.id,
          err: {
            message: error instanceof Error ? error.message : "unknown error"
          }
        },
        "Reconciliation claim failed for repository"
      );
    }
  }

  logger.debug(
    { count: scheduled.length, candidates: candidates.length },
    "Reconciliation fan-out complete"
  );

  return scheduled;
};
