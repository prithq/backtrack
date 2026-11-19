import type { PrismaClient } from "@backtrack/database";

/**
 * Deterministic maintenance metrics.
 *
 * No LLM, no heuristics: every value below is a documented, reproducible query
 * over persisted source data, so the same inputs always produce the same output.
 *
 * Definitions (all windows are UTC):
 *  - open issue:        issue state OPEN, not tombstoned
 *  - closed in period:  issue CLOSED with remoteClosedAt inside the window
 *  - stale issue:       OPEN and remoteUpdatedAt older than `staleIssueDays`
 *                       (inactivity, NOT creation age)
 *  - unassigned issue:  OPEN with no IssueAssignee rows
 *  - open PR:           PullRequest state OPEN, not tombstoned
 *  - draft PR:          OPEN and draft = true
 *  - stale PR:          OPEN and the underlying issue's remoteUpdatedAt older
 *                       than `stalePullRequestDays`
 *  - first issue response: earliest comment by a human actor who is not the
 *                       issue author; bots are excluded; the mean is taken over
 *                       issues that received such a comment
 *  - first PR review:   earliest submitted review by a human who is not the PR
 *                       author; bot reviews excluded
 *  - PR cycle time:     remoteCreatedAt -> mergedAt for PRs merged in the window
 *  - active contributor: distinct non-bot actor with recorded activity in the
 *                       last `activeContributorDays`
 *
 * Averages are integer seconds and are `null` when there is no qualifying
 * sample, so "no data" is never confused with "zero seconds".
 */

export interface MetricsConfig {
  staleIssueDays: number;
  stalePullRequestDays: number;
  activeContributorDays: number;
}

export interface MetricValues {
  openIssues: number;
  closedIssuesInPeriod: number;
  staleOpenIssues: number;
  unassignedOpenIssues: number;
  openPullRequests: number;
  draftPullRequests: number;
  staleOpenPullRequests: number;
  avgIssueFirstResponseSeconds: number | null;
  avgPullRequestFirstReviewSeconds: number | null;
  avgPullRequestMergeCycleSeconds: number | null;
  activeContributors30d: number;
  contributorActivityDistribution: {
    steadies: number;
    active: number;
    core: number;
    total: number;
  };
}

const DAY_MS = 24 * 60 * 60 * 1_000;

export const windowToStart = (
  window: string,
  now: Date
): Date | null => {
  const match = window.match(/^(\d+)d$/);
  if (!match) {
    return null;
  }

  const days = Number(match[1]);
  return new Date(now.getTime() - days * DAY_MS);
};

/** Truncates to UTC midnight, the snapshot identity. */
export const toUtcDate = (date: Date): Date =>
  new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );

const averageSeconds = (durations: number[]): number | null => {
  if (durations.length === 0) {
    return null;
  }

  const total = durations.reduce((sum, value) => sum + value, 0);
  // Rounded to whole seconds; deterministic for a given input set.
  return Math.round(total / durations.length / 1_000);
};

export interface CalculateMetricsInput {
  client: PrismaClient;
  repositoryId: string;
  window: string;
  now: Date;
  config: MetricsConfig;
}

export const calculateRepositoryMetrics = async (
  input: CalculateMetricsInput
): Promise<MetricValues> => {
  const { client, repositoryId, window, now, config } = input;

  const periodStart = windowToStart(window, now);
  const staleIssueBefore = new Date(now.getTime() - config.staleIssueDays * DAY_MS);
  const stalePullBefore = new Date(
    now.getTime() - config.stalePullRequestDays * DAY_MS
  );
  const activeContributorStart = new Date(
    now.getTime() - config.activeContributorDays * DAY_MS
  );

  const openIssues = await client.issue.count({
    where: {
      repositoryId,
      state: "OPEN",
      deletedAt: null,
      // A PR-backed issue is a conversation, but it is not an issue metric.
      pullRequest: { is: null }
    }
  });

  const closedIssuesInPeriod = await client.issue.count({
    where: {
      repositoryId,
      state: "CLOSED",
      deletedAt: null,
      pullRequest: { is: null },
      remoteClosedAt: {
        not: null,
        ...(periodStart ? { gte: periodStart } : {}),
        lte: now
      }
    }
  });

  const staleOpenIssues = await client.issue.count({
    where: {
      repositoryId,
      state: "OPEN",
      deletedAt: null,
      pullRequest: { is: null },
      remoteUpdatedAt: { lt: staleIssueBefore }
    }
  });

  const unassignedOpenIssues = await client.issue.count({
    where: {
      repositoryId,
      state: "OPEN",
      deletedAt: null,
      pullRequest: { is: null },
      assignees: { none: {} }
    }
  });

  const openPullRequests = await client.pullRequest.count({
    where: { repositoryId, state: "OPEN", deletedAt: null }
  });

  const draftPullRequests = await client.pullRequest.count({
    where: { repositoryId, state: "OPEN", deletedAt: null, draft: true }
  });

  const staleOpenPullRequests = await client.pullRequest.count({
    where: {
      repositoryId,
      state: "OPEN",
      deletedAt: null,
      issue: { deletedAt: null, remoteUpdatedAt: { lt: stalePullBefore } }
    }
  });

  const avgIssueFirstResponseSeconds = await averageFirstIssueResponse(
    client,
    repositoryId,
    periodStart,
    now
  );

  const avgPullRequestFirstReviewSeconds = await averageFirstReview(
    client,
    repositoryId,
    periodStart,
    now
  );

  const avgPullRequestMergeCycleSeconds = await averageMergeCycle(
    client,
    repositoryId,
    periodStart,
    now
  );

  const contributorRows = await client.repositoryContributor.findMany({
    where: { repositoryId },
    select: {
      lastSeenAt: true,
      issuesOpened: true,
      pullRequestsOpened: true,
      reviewsSubmitted: true,
      commentsCreated: true,
      commitsAuthored: true,
      actor: { select: { accountType: true } }
    }
  });

  // Bots are excluded from human contributor metrics.
  const humanRows = contributorRows.filter(
    (row) => row.actor.accountType !== "BOT"
  );

  const activeContributors30d = humanRows.filter(
    (row) => row.lastSeenAt >= activeContributorStart
  ).length;

  const distribution = { steadies: 0, active: 0, core: 0, total: humanRows.length };

  for (const row of humanRows) {
    const activity =
      row.issuesOpened +
      row.pullRequestsOpened +
      row.reviewsSubmitted +
      row.commentsCreated +
      row.commitsAuthored;

    // Contribution bands. Documented so Part 4 can rely on them.
    if (activity >= 20) {
      distribution.core += 1;
    } else if (activity >= 5) {
      distribution.active += 1;
    } else if (activity >= 1) {
      distribution.steadies += 1;
    }
  }

  return {
    openIssues,
    closedIssuesInPeriod,
    staleOpenIssues,
    unassignedOpenIssues,
    openPullRequests,
    draftPullRequests,
    staleOpenPullRequests,
    avgIssueFirstResponseSeconds,
    avgPullRequestFirstReviewSeconds,
    avgPullRequestMergeCycleSeconds,
    activeContributors30d,
    contributorActivityDistribution: distribution
  };
};

/**
 * Mean time from issue creation to its first human, non-author comment.
 *
 * Bots and the author are excluded, and tombstoned comments are ignored.
 */
const averageFirstIssueResponse = async (
  client: PrismaClient,
  repositoryId: string,
  periodStart: Date | null,
  now: Date
): Promise<number | null> => {
  const issues = await client.issue.findMany({
    where: {
      repositoryId,
      deletedAt: null,
      pullRequest: { is: null },
      ...(periodStart
        ? { remoteCreatedAt: { gte: periodStart, lte: now } }
        : { remoteCreatedAt: { lte: now } })
    },
    select: {
      id: true,
      remoteCreatedAt: true,
      authorId: true,
      comments: {
        where: {
          deletedAt: null,
          author: { accountType: { not: "BOT" } }
        },
        select: { remoteCreatedAt: true, authorId: true },
        orderBy: { remoteCreatedAt: "asc" }
      }
    }
  });

  const durations: number[] = [];

  for (const issue of issues) {
    const first = issue.comments.find(
      (comment) =>
        comment.authorId !== null &&
        comment.authorId !== issue.authorId &&
        comment.remoteCreatedAt >= issue.remoteCreatedAt
    );

    if (first) {
      durations.push(first.remoteCreatedAt.getTime() - issue.remoteCreatedAt.getTime());
    }
  }

  return averageSeconds(durations);
};

/**
 * Mean time from PR creation to its first human, non-author review.
 *
 * Only submitted reviews count; pending reviews are not a response.
 */
const averageFirstReview = async (
  client: PrismaClient,
  repositoryId: string,
  periodStart: Date | null,
  now: Date
): Promise<number | null> => {
  const pulls = await client.pullRequest.findMany({
    where: {
      repositoryId,
      deletedAt: null,
      ...(periodStart
        ? { remoteCreatedAt: { gte: periodStart, lte: now } }
        : { remoteCreatedAt: { lte: now } })
    },
    select: {
      remoteCreatedAt: true,
      authorId: true,
      reviews: {
        where: {
          submittedAt: { not: null },
          state: { not: "PENDING" },
          author: { accountType: { not: "BOT" } }
        },
        select: { submittedAt: true, authorId: true },
        orderBy: { submittedAt: "asc" }
      }
    }
  });

  const durations: number[] = [];

  for (const pull of pulls) {
    const first = pull.reviews.find(
      (review) =>
        review.submittedAt !== null &&
        review.authorId !== null &&
        review.authorId !== pull.authorId &&
        review.submittedAt >= pull.remoteCreatedAt
    );

    if (first?.submittedAt) {
      durations.push(first.submittedAt.getTime() - pull.remoteCreatedAt.getTime());
    }
  }

  return averageSeconds(durations);
};

/** Mean cycle time for PRs merged inside the window. */
const averageMergeCycle = async (
  client: PrismaClient,
  repositoryId: string,
  periodStart: Date | null,
  now: Date
): Promise<number | null> => {
  const pulls = await client.pullRequest.findMany({
    where: {
      repositoryId,
      deletedAt: null,
      merged: true,
      mergedAt: {
        not: null,
        ...(periodStart ? { gte: periodStart } : {}),
        lte: now
      }
    },
    select: { remoteCreatedAt: true, mergedAt: true }
  });

  const durations: number[] = [];

  for (const pull of pulls) {
    if (pull.mergedAt) {
      const duration = pull.mergedAt.getTime() - pull.remoteCreatedAt.getTime();
      // A negative duration means clock skew in the payload; drop it rather
      // than distorting the mean.
      if (duration >= 0) {
        durations.push(duration);
      }
    }
  }

  return averageSeconds(durations);
};

export interface PersistSnapshotInput {
  client: PrismaClient;
  organizationId: string;
  repositoryId: string;
  snapshotDate: Date;
  window: string;
  values: MetricValues;
}

/**
 * Upserts the daily snapshot. The unique key is (repositoryId, snapshotDate,
 * window), so recomputing a day overwrites instead of duplicating.
 */
export const persistMetricSnapshot = async (
  input: PersistSnapshotInput
): Promise<void> => {
  const { client, organizationId, repositoryId, snapshotDate, window, values } =
    input;

  await client.repositoryMetricSnapshot.upsert({
    where: {
      repositoryId_snapshotDate_window: {
        repositoryId,
        snapshotDate: toUtcDate(snapshotDate),
        window
      }
    },
    create: {
      organizationId,
      repositoryId,
      snapshotDate: toUtcDate(snapshotDate),
      window,
      ...values,
      contributorActivityDistribution: values.contributorActivityDistribution,
      calculatedAt: new Date()
    },
    update: {
      ...values,
      contributorActivityDistribution: values.contributorActivityDistribution,
      calculatedAt: new Date()
    }
  });
};
