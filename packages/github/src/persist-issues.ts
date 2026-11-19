import type { DbClient } from "./resolve.js";
import { recordContributorActivity, upsertActorOrNull } from "./resolve.js";
import type {
  NormalizedIssue,
  NormalizedLabel,
  NormalizedMilestone,
  NormalizedPullRequest
} from "./normalize.js";

/**
 * Issue and pull-request persistence.
 *
 * A pull request is stored as an `Issue` row plus a `PullRequest` row keyed on
 * the same `issueId`. GitHub's `issues` endpoint returns both, so every caller
 * converts PRs through `upsertPullRequest`, which reuses the shared issue row
 * instead of creating a second record.
 */

export interface UpsertContext {
  organizationId: string;
  repositoryId: string;
}

export interface UpsertIssueInput extends UpsertContext {
  issue: NormalizedIssue;
  /**
   * Set by `upsertPullRequest`: the same conversation is a pull request even
   * when the payload shape itself has no `pull_request` marker.
   */
  isPullRequest?: boolean;
}

export interface UpsertedIssue {
  issueId: string;
  authorId: string | null;
}

const upsertMilestone = async (
  client: DbClient,
  context: UpsertContext,
  milestone: NormalizedMilestone
): Promise<string> => {
  const row = await client.milestone.upsert({
    where: {
      repositoryId_githubMilestoneId: {
        repositoryId: context.repositoryId,
        githubMilestoneId: milestone.githubMilestoneId
      }
    },
    create: {
      organizationId: context.organizationId,
      repositoryId: context.repositoryId,
      githubMilestoneId: milestone.githubMilestoneId,
      number: milestone.number,
      title: milestone.title,
      description: milestone.description,
      state: milestone.state,
      dueOn: milestone.dueOn,
      remoteCreatedAt: milestone.remoteCreatedAt,
      remoteUpdatedAt: milestone.remoteUpdatedAt,
      remoteClosedAt: milestone.remoteClosedAt
    },
    update: {
      number: milestone.number,
      title: milestone.title,
      description: milestone.description,
      state: milestone.state,
      dueOn: milestone.dueOn,
      remoteUpdatedAt: milestone.remoteUpdatedAt,
      remoteClosedAt: milestone.remoteClosedAt,
      // A milestone reappearing upstream clears its tombstone.
      deletedAt: null
    },
    select: { id: true }
  });

  return row.id;
};

/**
 * Upserts a repository label.
 *
 * Issue payloads embed label objects without a numeric id, so those are matched
 * by name. The id is only supplied by repository label events and by label
 * reconciliation. A placeholder row (id 0) is reused rather than created again,
 * and is upgraded in place when a real id arrives, so names never duplicate.
 */
export const upsertLabel = async (
  client: DbClient,
  context: UpsertContext,
  label: NormalizedLabel
): Promise<string> => {
  if (label.githubLabelId !== null) {
    // A real id may collide with an earlier placeholder row for the same name;
    // promote that row instead of inserting a second one.
    const placeholder = await client.repositoryLabel.findFirst({
      where: {
        repositoryId: context.repositoryId,
        name: label.name,
        githubLabelId: 0n
      },
      select: { id: true }
    });

    if (placeholder) {
      await client.repositoryLabel.update({
        where: { id: placeholder.id },
        data: {
          githubLabelId: label.githubLabelId,
          description: label.description,
          color: label.color,
          deletedAt: null
        }
      });

      return placeholder.id;
    }

    const row = await client.repositoryLabel.upsert({
      where: {
        repositoryId_githubLabelId: {
          repositoryId: context.repositoryId,
          githubLabelId: label.githubLabelId
        }
      },
      create: {
        organizationId: context.organizationId,
        repositoryId: context.repositoryId,
        githubLabelId: label.githubLabelId,
        name: label.name,
        description: label.description,
        color: label.color
      },
      update: {
        name: label.name,
        description: label.description,
        color: label.color,
        deletedAt: null
      },
      select: { id: true }
    });

    return row.id;
  }

  const existingByName = await client.repositoryLabel.findFirst({
    where: { repositoryId: context.repositoryId, name: label.name },
    select: { id: true }
  });

  if (existingByName) {
    await client.repositoryLabel.update({
      where: { id: existingByName.id },
      data: {
        description: label.description,
        color: label.color,
        deletedAt: null
      }
    });

    return existingByName.id;
  }

  const created = await client.repositoryLabel.create({
    data: {
      organizationId: context.organizationId,
      repositoryId: context.repositoryId,
      // Placeholder id: uniqueness is (repositoryId, githubLabelId), so this row
      // is promoted in place by the branch above once GitHub supplies the id.
      githubLabelId: 0n,
      name: label.name,
      description: label.description,
      color: label.color
    },
    select: { id: true }
  });

  return created.id;
};

/**
 * Writes the shared issue fields. Returns the local issue id and author.
 *
 * Out-of-order safety: `remoteUpdatedAt` is compared before the write. A stale
 * payload only refreshes nothing but the tombstone state, so a late "opened"
 * delivery cannot reopen a closed issue.
 */
export const upsertIssue = async (
  client: DbClient,
  input: UpsertIssueInput
): Promise<UpsertedIssue> => {
  const { issue, organizationId, repositoryId } = input;
  const isPullRequest = issue.isPullRequest || input.isPullRequest === true;

  const authorId = await upsertActorOrNull(client, issue.author);
  const milestoneId = issue.milestone
    ? await upsertMilestone(client, { organizationId, repositoryId }, issue.milestone)
    : null;

  // Conversation identity is the repository-scoped number, not the REST object
  // id: GitHub gives a pull request and its issue facade different ids even
  // though they are the same conversation.
  const existing = await client.issue.findUnique({
    where: {
      repositoryId_number: {
        repositoryId,
        number: issue.number
      }
    },
    select: { id: true, remoteUpdatedAt: true }
  });

  const stale =
    existing !== null &&
    issue.remoteUpdatedAt.getTime() < existing.remoteUpdatedAt.getTime();

  if (existing && stale) {
    // Keep the newer stored state; only clear a tombstone if GitHub is telling
    // us the resource exists again.
    if (issue.state !== "CLOSED") {
      await client.issue.update({
        where: { id: existing.id },
        data: { deletedAt: null }
      });
    }

    return { issueId: existing.id, authorId };
  }

  const row = await client.issue.upsert({
    where: {
      repositoryId_number: {
        repositoryId,
        number: issue.number
      }
    },
    create: {
      organizationId,
      repositoryId,
      githubIssueId: issue.githubIssueId,
      number: issue.number,
      title: issue.title,
      body: issue.body,
      state: issue.state,
      stateReason: issue.stateReason,
      locked: issue.locked,
      authorId,
      milestoneId,
      commentsCount: issue.commentsCount,
      htmlUrl: issue.htmlUrl,
      remoteCreatedAt: issue.remoteCreatedAt,
      remoteUpdatedAt: issue.remoteUpdatedAt,
      remoteClosedAt: issue.remoteClosedAt
    },
    update: {
      // The id is metadata, not identity: an issues-payload delivery and a
      // pull_request-payload delivery for the same conversation carry different
      // GitHub object ids, and both must converge on this row.
      githubIssueId: issue.githubIssueId,
      number: issue.number,
      title: issue.title,
      body: issue.body,
      state: issue.state,
      stateReason: issue.stateReason,
      locked: issue.locked,
      authorId,
      milestoneId,
      commentsCount: issue.commentsCount,
      htmlUrl: issue.htmlUrl,
      remoteUpdatedAt: issue.remoteUpdatedAt,
      remoteClosedAt: issue.remoteClosedAt,
      deletedAt: null
    },
    select: { id: true }
  });

  await syncIssueAssignees(client, row.id, issue);
  await syncIssueLabels(client, { organizationId, repositoryId }, row.id, issue.labels);

  if (authorId) {
    await recordContributorActivity(client, {
      organizationId,
      repositoryId,
      actorId: authorId,
      seenAt: issue.remoteCreatedAt,
      // Count only the first time this conversation is stored. Sync re-runs and
      // every later issue event replay the same "opened" fact; incrementing on
      // each call would inflate the contributor distribution without bound.
      activity:
        existing === null && !isPullRequest ? { issuesOpened: 1 } : {}
    });
  }

  return { issueId: row.id, authorId };
};

const syncIssueAssignees = async (
  client: DbClient,
  issueId: string,
  issue: NormalizedIssue
): Promise<void> => {
  const actorIds: string[] = [];

  for (const assignee of issue.assignees) {
    const actorId = await upsertActorOrNull(client, assignee);
    if (actorId) {
      actorIds.push(actorId);
    }
  }

  // Assignees are a small, fully-specified set in every payload, so replacing
  // the join rows is both correct and idempotent.
  await client.issueAssignee.deleteMany({
    where: { issueId, actorId: { notIn: actorIds } }
  });

  for (const actorId of actorIds) {
    await client.issueAssignee.upsert({
      where: { issueId_actorId: { issueId, actorId } },
      create: { issueId, actorId },
      update: {}
    });
  }
};

const syncIssueLabels = async (
  client: DbClient,
  context: UpsertContext,
  issueId: string,
  labels: NormalizedLabel[]
): Promise<void> => {
  const labelIds: string[] = [];

  for (const label of labels) {
    labelIds.push(await upsertLabel(client, context, label));
  }

  await client.issueLabel.deleteMany({
    where: { issueId, labelId: { notIn: labelIds } }
  });

  for (const labelId of labelIds) {
    await client.issueLabel.upsert({
      where: { issueId_labelId: { issueId, labelId } },
      create: { issueId, labelId },
      update: {}
    });
  }
};

export interface UpsertPullRequestInput extends UpsertContext {
  issue: NormalizedIssue;
  pullRequest: NormalizedPullRequest;
}

export interface UpsertedPullRequest {
  issueId: string;
  pullRequestId: string;
}

export const upsertPullRequest = async (
  client: DbClient,
  input: UpsertPullRequestInput
): Promise<UpsertedPullRequest> => {
  const { organizationId, repositoryId, pullRequest } = input;

  // The shared Issue row is written first; a PR is never a separate identity.
  // The explicit flag keeps contributor activity accurate: a `pull_request`
  // payload has no issue-facade marker, so without it the PR would also count
  // as an opened issue.
  const { issueId } = await upsertIssue(client, {
    organizationId,
    repositoryId,
    issue: input.issue,
    isPullRequest: true
  });

  const existing = await client.pullRequest.findUnique({
    where: {
      repositoryId_githubPullRequestId: {
        repositoryId,
        githubPullRequestId: pullRequest.githubPullRequestId
      }
    },
    select: { id: true, remoteUpdatedAt: true, deletedAt: true }
  });

  // Out-of-order safety, mirroring `upsertIssue`: a late "opened" delivery must
  // never reopen a PR that a newer "closed"/"merged" delivery already updated.
  const stale =
    existing !== null &&
    input.issue.remoteUpdatedAt.getTime() < existing.remoteUpdatedAt.getTime();

  if (existing && stale) {
    // The resource still exists upstream, so a tombstone may be cleared, but no
    // lifecycle, diffstat or reviewer state may move backwards.
    if (input.issue.state !== "CLOSED" && existing.deletedAt !== null) {
      await client.pullRequest.update({
        where: { id: existing.id },
        data: { deletedAt: null }
      });
    }

    return { issueId, pullRequestId: existing.id };
  }

  const authorId = await upsertActorOrNull(client, input.issue.author);

  const row = existing
    ? await client.pullRequest.update({
        where: { id: existing.id },
        data: {
          organizationId,
          authorId,
          draft: pullRequest.draft,
          merged: pullRequest.merged,
          mergedAt: pullRequest.mergedAt,
          mergeCommitSha: pullRequest.mergeCommitSha,
          baseRef: pullRequest.baseRef,
          headRef: pullRequest.headRef,
          additions: pullRequest.additions,
          deletions: pullRequest.deletions,
          changedFiles: pullRequest.changedFiles,
          commitsCount: pullRequest.commitsCount,
          reviewCommentsCount: pullRequest.reviewCommentsCount,
          htmlUrl: pullRequest.htmlUrl,
          remoteUpdatedAt: input.issue.remoteUpdatedAt,
          remoteClosedAt: input.issue.remoteClosedAt,
          deletedAt: null,
          // Mark review data stale only when the upstream snapshot actually
          // moved. Re-upserting an unchanged PR must not make every PR dirty on
          // every sync, otherwise batching would devolve into full rescans.
          // A genuine upstream change also clears backoff/dead-letter state so
          // the new revision is retried promptly.
          ...(input.issue.remoteUpdatedAt.getTime() >
          existing.remoteUpdatedAt.getTime()
            ? {
                reviewDirty: true,
                reviewFailures: 0,
                reviewLastError: null,
                reviewNextAttemptAt: null,
                reviewDeadLetteredAt: null
              }
            : {}),
          state:
            pullRequest.merged
              ? "MERGED"
              : input.issue.state === "CLOSED"
                ? "CLOSED"
                : "OPEN"
        },
        select: { id: true }
      })
    : await client.pullRequest.create({
        data: {
          issueId,
          organizationId,
          repositoryId,
          githubPullRequestId: pullRequest.githubPullRequestId,
          authorId,
          state: pullRequest.merged
            ? "MERGED"
            : input.issue.state === "CLOSED"
              ? "CLOSED"
              : "OPEN",
          draft: pullRequest.draft,
          merged: pullRequest.merged,
          mergedAt: pullRequest.mergedAt,
          mergeCommitSha: pullRequest.mergeCommitSha,
          baseRef: pullRequest.baseRef,
          headRef: pullRequest.headRef,
          additions: pullRequest.additions,
          deletions: pullRequest.deletions,
          changedFiles: pullRequest.changedFiles,
          commitsCount: pullRequest.commitsCount,
          reviewCommentsCount: pullRequest.reviewCommentsCount,
          htmlUrl: pullRequest.htmlUrl,
          remoteCreatedAt: input.issue.remoteCreatedAt,
          remoteUpdatedAt: input.issue.remoteUpdatedAt,
          remoteClosedAt: input.issue.remoteClosedAt,
          reviewDirty: true
        },
        select: { id: true }
      });

  await syncRequestedReviewers(client, row.id, pullRequest);

  if (authorId) {
    await recordContributorActivity(client, {
      organizationId,
      repositoryId,
      actorId: authorId,
      seenAt: input.issue.remoteCreatedAt,
      // Counted only on creation so a synchronize/close event does not inflate
      // the contributor distribution.
      activity: existing ? {} : { pullRequestsOpened: 1 }
    });
  }

  return { issueId, pullRequestId: row.id };
};

const syncRequestedReviewers = async (
  client: DbClient,
  pullRequestId: string,
  pullRequest: NormalizedPullRequest
): Promise<void> => {
  const actorIds: string[] = [];

  for (const reviewer of pullRequest.requestedReviewers) {
    const actorId = await upsertActorOrNull(client, reviewer);
    if (actorId) {
      actorIds.push(actorId);
    }
  }

  await client.pullRequestRequestedReviewer.deleteMany({
    where: { pullRequestId, actorId: { notIn: actorIds } }
  });

  for (const actorId of actorIds) {
    await client.pullRequestRequestedReviewer.upsert({
      where: { pullRequestId_actorId: { pullRequestId, actorId } },
      create: { pullRequestId, actorId },
      update: {}
    });
  }
};

/** Tombstones an issue that was deleted upstream. History is preserved. */
export const tombstoneIssue = async (
  client: DbClient,
  input: { repositoryId: string; number: number; deletedAt: Date }
): Promise<void> => {
  await client.issue.updateMany({
    where: {
      repositoryId: input.repositoryId,
      number: input.number
    },
    data: { deletedAt: input.deletedAt }
  });
};

/** Tombstones a label removed upstream. */
export const tombstoneLabel = async (
  client: DbClient,
  input: { repositoryId: string; githubLabelId: bigint; deletedAt: Date }
): Promise<void> => {
  await client.repositoryLabel.updateMany({
    where: {
      repositoryId: input.repositoryId,
      githubLabelId: input.githubLabelId
    },
    data: { deletedAt: input.deletedAt }
  });
};

/** Tombstones a milestone removed upstream. */
export const tombstoneMilestone = async (
  client: DbClient,
  input: { repositoryId: string; githubMilestoneId: bigint; deletedAt: Date }
): Promise<void> => {
  await client.milestone.updateMany({
    where: {
      repositoryId: input.repositoryId,
      githubMilestoneId: input.githubMilestoneId
    },
    data: { deletedAt: input.deletedAt }
  });
};
