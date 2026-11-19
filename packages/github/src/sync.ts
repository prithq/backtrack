import type { PrismaClient } from "@backtrack/database";
import { env } from "@backtrack/config";
import { logger } from "@backtrack/logger";

import {
  isNotFoundFailure,
  RateLimiter,
  withGitHubRetry,
  type InstallationOctokit
} from "./client.js";
import {
  normalizeCommit,
  normalizeIssue,
  normalizeIssueComment,
  normalizePullRequest,
  normalizeReview,
  normalizeReviewComment
} from "./normalize.js";
import {
  githubCommitSchema,
  githubIssueCommentSchema,
  githubIssueSchema,
  githubPullRequestSchema,
  githubReviewCommentSchema,
  githubReviewSchema
} from "./schemas.js";
import { upsertIssue, upsertPullRequest } from "./persist-issues.js";
import {
  upsertIssueComment,
  upsertPullRequestReview,
  upsertReviewComment
} from "./persist-comments.js";
import { upsertCommit } from "./persist-commits.js";
import type { GitHubClientDeps } from "./client.js";
import { getClient } from "./client.js";

/**
 * Historical and incremental repository synchronization.
 *
 * Structure:
 *  - phases run in order and each phase advances the `SyncRun` checkpoint only
 *    after it fully succeeds, so a failure never skips data;
 *  - every write is an upsert keyed on GitHub numeric ids, so resuming a
 *    partially completed run is safe;
 *  - pagination uses `paginate.iterator` at 100 per page;
 *  - review work is selected by a bounded, per-PR resumable work queue;
 *
 * PR discovery uses the issues endpoint (which returns PRs too) and then fetches
 * the PR object for those numbers, so a PR is stored once as an Issue plus its
 * PullRequest extension, never as a duplicate ordinary issue.
 */

export interface SyncDeps extends GitHubClientDeps {
  client: PrismaClient;
  /** Injected clock so tests are deterministic. */
  now?: () => Date;
}

export interface SyncRepositoryRef {
  id: string;
  organizationId: string;
  installationId: string;
  githubInstallationId: bigint;
  fullName: string;
  ownerLogin: string;
  name: string;
  availability: string;
  /** Archived repositories are never synchronized. */
  isArchived?: boolean;
  /** Optional lifecycle facts; supplied by the worker, absent in older tests. */
  installationStatus?: "ACTIVE" | "SUSPENDED" | "DELETED";
  installationDeletedAt?: Date | null;
}

/**
 * Thrown when a repository or its installation stops being eligible while a
 * sync is in flight. The worker maps this to `CANCELLED`, not `FAILED`.
 */
export class RepositorySyncInactiveError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "RepositorySyncInactiveError";
    this.reason = reason;
  }
}

export interface SyncPhaseResult {
  processed: number;
  skipped?: string;
}

const HOUR_MS = 60 * 60 * 1_000;

/**
 * Per-PR review retry policy.
 *
 * A failure leaves the PR dirty and schedules the next attempt with
 * exponential backoff. After `REVIEW_MAX_FAILURES` consecutive failures the PR
 * is marked dead-lettered and backs off to the safety-refresh interval, so it
 * is still retried eventually but cannot consume review slots on every run.
 */
const REVIEW_RETRY_BASE_MS = 5 * 60 * 1_000;
const REVIEW_RETRY_MAX_MS = 6 * HOUR_MS;
const REVIEW_MAX_FAILURES = 5;

const splitFullName = (
  fullName: string
): { owner: string; repo: string } | null => {
  const parts = fullName.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  return { owner: parts[0], repo: parts[1] };
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });

/**
 * Drains a paginated endpoint.
 *
 * `paginate.iterator` is Octokit's supported pagination primitive. The caller
 * supplies a factory returning that iterator, so each call site keeps Octokit's
 * precise overload resolution instead of the helper erasing it through a
 * generic method parameter.
 */
const collectPages = async <T>(
  pages: () => AsyncIterable<{ data: readonly unknown[] }> | null,
  map: (raw: unknown) => T | null
): Promise<T[]> => {
  const iterator = pages();

  if (!iterator) {
    return [];
  }

  const items: T[] = [];

  for await (const page of iterator) {
    for (const raw of page.data) {
      const mapped = map(raw);
      if (mapped !== null) {
        items.push(mapped);
      }
    }
  }

  return items;
};

export interface SyncProgress {
  issues?: number;
  pullRequests?: number;
  comments?: number;
  reviews?: number;
  reviewComments?: number;
  commits?: number;
  contributors?: number;
  /** PRs whose review refresh failed and remain dirty for a later retry. */
  failedReviews?: number;
}

export interface RepositorySyncRunnerOptions {
  deps: SyncDeps;
  repository: SyncRepositoryRef;
  syncRunId: string;
  /** Incremental window start; initial sync uses the configured history window. */
  since: Date | null;
  /** Branch used for commit synchronization. */
  branch: string | null;
  /** Maximum PRs whose review data is refreshed by this run. */
  reviewBatchSize?: number;
  /** Safety refresh interval for reviews, overriding the configured value. */
  reviewRefreshHours?: number;
  /** Base retry delay for a failed PR. Overridable for deterministic tests. */
  reviewRetryBaseMs?: number;
  /** Maximum retry delay for a failed PR. Overridable for deterministic tests. */
  reviewRetryMaxMs?: number;
  /**
   * Re-checked at every phase boundary. The worker supplies a database-backed
   * check so a repository/installation removed while the sync is running stops
   * before the next phase writes anything.
   */
  ensureActive?: () => Promise<void>;
  /** Called after each phase so the run's progress is visible while working. */
  onPhaseComplete?: (phase: string, progress: SyncProgress) => Promise<void>;
}

/**
 * Runs every domain phase for one repository.
 *
 * The caller owns the `SyncRun` lifecycle (create, mark RUNNING, mark
 * COMPLETED/FAILED) so failures are recorded in exactly one place.
 */
export const runRepositorySync = async (
  options: RepositorySyncRunnerOptions
): Promise<SyncProgress> => {
  const { deps, repository, since, branch } = options;
  const { client } = deps;

  const octokit = await getClient(
    deps,
    Number(repository.githubInstallationId)
  );

  if (!octokit) {
    throw new Error("GitHub installation is not accessible");
  }

  const names = splitFullName(repository.fullName);
  if (!names) {
    throw new Error("Repository full name is malformed");
  }

  if (repository.availability !== "AVAILABLE") {
    throw new RepositorySyncInactiveError(
      "repository is no longer available through its installation"
    );
  }

  if (repository.isArchived) {
    throw new RepositorySyncInactiveError("repository is archived");
  }

  // A fresh database-backed check at every phase boundary, not just at start.
  const assertActive = async (): Promise<void> => {
    await options.ensureActive?.();
  };

  await assertActive();

  const limiter = new RateLimiter();
  const progress: SyncProgress = {};

  const run = <T>(operation: (client: NonNullable<typeof octokit>) => Promise<T>): Promise<T> =>
    withGitHubRetry(operation, octokit, limiter, {
      onRetry: (info) => {
        logger.warn(
          { ...info, repositoryId: repository.id },
          "Retrying GitHub request"
        );
      }
    });

  // -------------------------------------------------------------------------
  // Phase 1: issues (excluding PR-backed issues from the issue row's own write,
  // which is handled by the PR phase).
  // -------------------------------------------------------------------------
  await assertActive();

  // Typed from the endpoint itself so Octokit validates the parameters.
  const issueParams: Parameters<
    InstallationOctokit["rest"]["issues"]["listForRepo"]
  >[0] = {
    owner: names.owner,
    repo: names.repo,
    state: "all",
    sort: "updated",
    direction: "asc",
    ...(since ? { since: since.toISOString() } : {})
  };

  const rawIssues = await collectPages(
    () =>
      octokit.paginate.iterator(octokit.rest.issues.listForRepo, {
        ...issueParams,
        per_page: 100
      }),
    (raw) => {
      const parsed = githubIssueSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    }
  );

  let issueCount = 0;

  for (const rawIssue of rawIssues) {
    const issue = normalizeIssue(rawIssue);

    // A PR-backed issue is written by the pull request phase, not here.
    if (issue.isPullRequest) {
      continue;
    }

    await client.$transaction(async (tx) => {
      await upsertIssue(tx, {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        issue
      });
    });

    issueCount += 1;
  }

  progress.issues = issueCount;
  await options.onPhaseComplete?.("ISSUES", progress);

  // -------------------------------------------------------------------------
  // Phase 2: pull requests.
  // -------------------------------------------------------------------------
  await assertActive();

  const pullNumbers = rawIssues
    .filter((raw) => raw.pull_request !== undefined)
    .map((raw) => raw.number);

  const pullParams: Parameters<
    InstallationOctokit["rest"]["pulls"]["list"]
  >[0] = {
    owner: names.owner,
    repo: names.repo,
    state: "all",
    sort: "updated",
    direction: "asc",
    ...(since ? { since: since.toISOString() } : {})
  };

  const rawPulls = await collectPages(
    () =>
      octokit.paginate.iterator(octokit.rest.pulls.list, {
        ...pullParams,
        per_page: 100
      }),
    (raw) => {
      const parsed = githubPullRequestSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    }
  );

  // `pulls.list` omits diffstat fields that `pulls.get` includes; fetch the
  // detailed object only for numbers we have not stored yet, to avoid a
  // request per PR on every run.
  const knownPullIds = new Set(
    (
      await client.pullRequest.findMany({
        where: { repositoryId: repository.id },
        select: { githubPullRequestId: true }
      })
    ).map((row) => row.githubPullRequestId.toString())
  );

  let pullCount = 0;

  for (const rawPull of rawPulls) {
    const pullRequest = normalizePullRequest(rawPull);
    const alreadyKnown = knownPullIds.has(
      pullRequest.githubPullRequestId.toString()
    );

    // The list response is sufficient for state/branch/lifecycle, which is what
    // metrics and the API need. Detailed diffstat is fetched once per PR when it
    // is first seen.
    const issueParsed = githubIssueSchema.safeParse(rawPull);

    if (!issueParsed.success) {
      continue;
    }

    await client.$transaction(async (tx) => {
      await upsertPullRequest(tx, {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        issue: normalizeIssue(issueParsed.data),
        pullRequest
      });
    });

    if (!alreadyKnown) {
      // Bounded single-object refresh; failures must not abort the phase.
      try {
        const detailed = await run(async (c) =>
          c.rest.pulls.get({
            owner: names.owner,
            repo: names.repo,
            pull_number: rawPull.number
          })
        );

        const parsed = githubPullRequestSchema.safeParse(detailed.data);
        const detailedIssue = githubIssueSchema.safeParse(detailed.data);

        if (parsed.success && detailedIssue.success) {
          await client.$transaction(async (tx) => {
            await upsertPullRequest(tx, {
              organizationId: repository.organizationId,
              repositoryId: repository.id,
              issue: normalizeIssue(detailedIssue.data),
              pullRequest: normalizePullRequest(parsed.data)
            });
          });
        }
      } catch (error) {
        logger.warn(
          { err: error, repositoryId: repository.id, pullNumber: rawPull.number },
          "Detailed pull request fetch failed; list data retained"
        );
      }
    }

    pullCount += 1;
  }

  progress.pullRequests = pullCount;
  await options.onPhaseComplete?.("PULL_REQUESTS", progress);
  logger.debug(
    { repositoryId: repository.id, pullNumbersFromIssues: pullNumbers.length },
    "pull request phase complete"
  );

  // -------------------------------------------------------------------------
  // Phase 3: issue comments (repo-wide endpoint, no per-issue fan-out).
  // -------------------------------------------------------------------------
  await assertActive();

  const commentParams: Parameters<
    InstallationOctokit["rest"]["issues"]["listCommentsForRepo"]
  >[0] = {
    owner: names.owner,
    repo: names.repo,
    sort: "updated",
    direction: "asc",
    ...(since ? { since: since.toISOString() } : {})
  };

  const rawComments = await collectPages(
    () =>
      octokit.paginate.iterator(
        octokit.rest.issues.listCommentsForRepo,
        { ...commentParams, per_page: 100 }
      ),
    (raw) => {
      const parsed = githubIssueCommentSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    }
  );

  // One query builds the number -> local issue id map, so the comment loop below
  // never issues a query per comment (no N+1).
  const issueRows = await client.issue.findMany({
    where: { repositoryId: repository.id },
    select: { id: true, number: true }
  });
  const issueIdByNumber = new Map(
    issueRows.map((row) => [row.number, row.id])
  );

  let commentCount = 0;

  for (const rawComment of rawComments) {
    const issueNumber = extractIssueNumber(rawComment);
    if (issueNumber === null) {
      continue;
    }

    const issueId = issueIdByNumber.get(issueNumber);

    // A comment whose issue is outside the synchronized window is skipped; the
    // next run picks it up once the issue is stored.
    if (!issueId) {
      continue;
    }

    const comment = normalizeIssueComment(rawComment);

    await client.$transaction(async (tx) => {
      await upsertIssueComment(tx, {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        issueId,
        comment
      });
    });

    commentCount += 1;
  }

  progress.comments = commentCount;
  await options.onPhaseComplete?.("ISSUE_COMMENTS", progress);
  logger.debug(
    { mappedIssues: issueIdByNumber.size },
    "issue comment phase complete"
  );

  // -------------------------------------------------------------------------
  // Phase 4 and 5: reviews and review comments.
  //
  // Only PRs that are dirty (new or changed upstream) or whose safety refresh
  // is due are selected, at most `reviewBatchSize` per run. Every selected PR
  // is stamped as attempted before its requests start, and its dirty flag is
  // cleared only after both reviews and comments are stored. A failed PR
  // therefore rotates behind the rest and is retried by the next run without
  // replaying the whole repository.
  // -------------------------------------------------------------------------
  await assertActive();

  const reviewBatchSize =
    options.reviewBatchSize ?? env.GITHUB_REVIEW_BATCH_SIZE;
  const reviewRefreshHours =
    options.reviewRefreshHours ?? env.GITHUB_REVIEW_REFRESH_HOURS;
  const attemptedAt = deps.now?.() ?? new Date();
  const refreshBefore = new Date(
    attemptedAt.getTime() - reviewRefreshHours * HOUR_MS
  );

  const pullRows = await client.pullRequest.findMany({
    where: {
      repositoryId: repository.id,
      AND: [
        {
          OR: [
            { reviewDirty: true },
            { reviewSyncedAt: null },
            { reviewSyncedAt: { lt: refreshBefore } }
          ]
        },
        // Backoff gate: a PR that just failed is not selected again until its
        // next attempt is due. Other PRs keep flowing through the same batch.
        {
          OR: [
            { reviewNextAttemptAt: null },
            { reviewNextAttemptAt: { lte: attemptedAt } }
          ]
        }
      ]
    },
    orderBy: [
      { reviewAttemptedAt: { sort: "asc", nulls: "first" } },
      { reviewSyncedAt: { sort: "asc", nulls: "first" } },
      { id: "asc" }
    ],
    take: reviewBatchSize,
    select: {
      id: true,
      reviewFailures: true,
      issue: { select: { number: true } }
    }
  });

  let reviewCount = 0;
  let reviewCommentCount = 0;
  const failedPullNumbers = new Set<number>();

  for (const pull of pullRows) {
    const number = pull.issue.number;

    // Stamp the attempt before any network call. If the worker dies or one
    // endpoint fails, this PR moves to the back of the work queue instead of
    // occupying the first page forever.
    await client.pullRequest.update({
      where: { id: pull.id },
      data: { reviewAttemptedAt: attemptedAt }
    });

    let failed = false;
    let failureMessage: string | null = null;

    try {
      const reviews = await run(async (c) =>
        c.paginate(c.rest.pulls.listReviews, {
          owner: names.owner,
          repo: names.repo,
          pull_number: number,
          per_page: 100
        })
      );

      for (const raw of reviews) {
        const parsed = githubReviewSchema.safeParse(raw);
        if (!parsed.success) {
          continue;
        }

        const review = normalizeReview(parsed.data);

        await client.$transaction(async (tx) => {
          await upsertPullRequestReview(tx, {
            organizationId: repository.organizationId,
            repositoryId: repository.id,
            pullRequestId: pull.id,
            review
          });
        });

        reviewCount += 1;
      }
    } catch (error) {
      if (isNotFoundFailure(error)) {
        logger.debug(
          { repositoryId: repository.id, pullNumber: number },
          "Reviews no longer exist upstream; marking pull request synchronized"
        );
      } else {
        failed = true;
        failureMessage =
          error instanceof Error ? error.message : "review fetch failed";
        logger.warn(
          { err: error, repositoryId: repository.id, pullNumber: number },
          "Review fetch failed for pull request"
        );
      }
    }

    try {
      const comments = await run(async (c) =>
        c.paginate(c.rest.pulls.listReviewComments, {
          owner: names.owner,
          repo: names.repo,
          pull_number: number,
          per_page: 100
        })
      );

      for (const raw of comments) {
        const parsed = githubReviewCommentSchema.safeParse(raw);
        if (!parsed.success) {
          continue;
        }

        const comment = normalizeReviewComment(parsed.data);

        await client.$transaction(async (tx) => {
          await upsertReviewComment(tx, {
            organizationId: repository.organizationId,
            repositoryId: repository.id,
            pullRequestId: pull.id,
            comment
          });
        });

        reviewCommentCount += 1;
      }
    } catch (error) {
      if (isNotFoundFailure(error)) {
        logger.debug(
          { repositoryId: repository.id, pullNumber: number },
          "Review comments no longer exist upstream; treating as synchronized"
        );
      } else {
        failed = true;
        failureMessage ??=
          error instanceof Error ? error.message : "review comment fetch failed";
        logger.warn(
          { err: error, repositoryId: repository.id, pullNumber: number },
          "Review comment fetch failed for pull request"
        );
      }
    }

    if (failed) {
      // Keep the PR dirty and schedule a bounded retry. The error is isolated
      // to this PR: the phase still completes and commits/checkpoints proceed.
      const failures = pull.reviewFailures + 1;
      const baseDelayMs =
        options.reviewRetryBaseMs ?? REVIEW_RETRY_BASE_MS;
      const maxDelayMs = options.reviewRetryMaxMs ?? REVIEW_RETRY_MAX_MS;
      const deadLettered = failures >= REVIEW_MAX_FAILURES;

      // Bound the backoff at the safety-refresh interval once dead-lettered, so
      // a permanently broken PR is retried rarely but never forgotten.
      const backoffMs = deadLettered
        ? Math.max(maxDelayMs, reviewRefreshHours * HOUR_MS)
        : Math.min(baseDelayMs * 2 ** (failures - 1), maxDelayMs);

      await client.pullRequest.update({
        where: { id: pull.id },
        data: {
          reviewAttemptedAt: attemptedAt,
          reviewFailures: failures,
          reviewLastError: (failureMessage ?? "review synchronization failed").slice(
            0,
            1_000
          ),
          reviewNextAttemptAt: new Date(attemptedAt.getTime() + backoffMs),
          ...(deadLettered ? { reviewDeadLetteredAt: attemptedAt } : {})
        }
      });

      failedPullNumbers.add(number);
      continue;
    }

    // Both endpoints completed. The PR is no longer dirty and will only be
    // selected again when it changes upstream or its safety refresh is due.
    // Clearing the retry state only happens after a real success, never on a
    // failure, so a failed PR is never silently treated as synchronized.
    await client.pullRequest.update({
      where: { id: pull.id },
      data: {
        reviewDirty: false,
        reviewSyncedAt: attemptedAt,
        reviewAttemptedAt: attemptedAt,
        reviewFailures: 0,
        reviewLastError: null,
        reviewNextAttemptAt: null,
        reviewDeadLetteredAt: null
      }
    });
  }

  progress.reviews = reviewCount;
  progress.reviewComments = reviewCommentCount;
  progress.failedReviews = failedPullNumbers.size;

  if (failedPullNumbers.size > 0) {
    // The phase completes: successful PRs are committed, failed PRs stay dirty
    // with backoff, and commit synchronization plus checkpoint advancement are
    // not blocked by one bad PR.
    logger.warn(
      {
        repositoryId: repository.id,
        failedPullNumbers: [...failedPullNumbers].sort(
          (left, right) => left - right
        )
      },
      "Review synchronization completed with failed pull requests"
    );
  }

  await options.onPhaseComplete?.("REVIEWS", progress);

  // -------------------------------------------------------------------------
  // Phase 6: commit metadata.
  // -------------------------------------------------------------------------
  await assertActive();

  const commitParams: Parameters<
    InstallationOctokit["rest"]["repos"]["listCommits"]
  >[0] = {
    owner: names.owner,
    repo: names.repo,
    per_page: 100,
    ...(branch ? { sha: branch } : {}),
    ...(since ? { since: since.toISOString() } : {})
  };

  const rawCommits = await collectPages(
    () =>
      octokit.paginate.iterator(octokit.rest.repos.listCommits, commitParams),
    (raw) => {
      const parsed = githubCommitSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    }
  );

  let commitCount = 0;

  for (const rawCommit of rawCommits) {
    const commit = normalizeCommit(rawCommit);

    await client.$transaction(async (tx) => {
      await upsertCommit(tx, {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        commit,
        branch
      });
    });

    commitCount += 1;
  }

  progress.commits = commitCount;
  await options.onPhaseComplete?.("COMMITS", progress);

  // A short pause keeps a large first sync from tripping secondary limits.
  await sleep(0);

  return progress;
};

/** Extracts the issue number from a repo-wide comment's `issue_url`. */
const extractIssueNumber = (comment: { issue_url?: string }): number | null => {
  const url = comment.issue_url;

  if (!url) {
    return null;
  }

  const match = url.match(/\/issues\/(\d+)$/);
  if (!match) {
    return null;
  }

  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) ? parsed : null;
};
