import type { DbClient } from "./resolve.js";
import { recordContributorActivity, upsertActorOrNull } from "./resolve.js";
import type {
  NormalizedIssueComment,
  NormalizedReview,
  NormalizedReviewComment
} from "./normalize.js";

/**
 * Comment, review and review-comment persistence.
 *
 * Every upsert is keyed on `(repositoryId, githubId)` and guarded by
 * `remoteUpdatedAt`, so a retried job or a redelivered event converges on the
 * same row instead of duplicating it.
 */

export interface UpsertIssueCommentInput {
  organizationId: string;
  repositoryId: string;
  issueId: string;
  comment: NormalizedIssueComment;
}

export const upsertIssueComment = async (
  client: DbClient,
  input: UpsertIssueCommentInput
): Promise<string> => {
  const { organizationId, repositoryId, issueId, comment } = input;
  const authorId = await upsertActorOrNull(client, comment.author);

  const existing = await client.issueComment.findUnique({
    where: {
      repositoryId_githubCommentId: {
        repositoryId,
        githubCommentId: comment.githubCommentId
      }
    },
    select: { id: true, remoteUpdatedAt: true }
  });

  if (
    existing &&
    comment.remoteUpdatedAt.getTime() < existing.remoteUpdatedAt.getTime()
  ) {
    return existing.id;
  }

  const row = await client.issueComment.upsert({
    where: {
      repositoryId_githubCommentId: {
        repositoryId,
        githubCommentId: comment.githubCommentId
      }
    },
    create: {
      organizationId,
      repositoryId,
      issueId,
      githubCommentId: comment.githubCommentId,
      authorId,
      body: comment.body,
      htmlUrl: comment.htmlUrl,
      remoteCreatedAt: comment.remoteCreatedAt,
      remoteUpdatedAt: comment.remoteUpdatedAt
    },
    update: {
      issueId,
      authorId,
      body: comment.body,
      htmlUrl: comment.htmlUrl,
      remoteUpdatedAt: comment.remoteUpdatedAt,
      deletedAt: null
    },
    select: { id: true }
  });

  if (authorId && !existing) {
    await recordContributorActivity(client, {
      organizationId,
      repositoryId,
      actorId: authorId,
      seenAt: comment.remoteCreatedAt,
      activity: { commentsCreated: 1 }
    });
  }

  return row.id;
};

export const tombstoneIssueComment = async (
  client: DbClient,
  input: { repositoryId: string; githubCommentId: bigint; deletedAt: Date }
): Promise<void> => {
  await client.issueComment.updateMany({
    where: {
      repositoryId: input.repositoryId,
      githubCommentId: input.githubCommentId
    },
    data: { deletedAt: input.deletedAt }
  });
};

export interface UpsertReviewInput {
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  review: NormalizedReview;
}

export const upsertPullRequestReview = async (
  client: DbClient,
  input: UpsertReviewInput
): Promise<string> => {
  const { organizationId, repositoryId, pullRequestId, review } = input;
  const authorId = await upsertActorOrNull(client, review.author);

  const existing = await client.pullRequestReview.findUnique({
    where: {
      repositoryId_githubReviewId: {
        repositoryId,
        githubReviewId: review.githubReviewId
      }
    },
    select: { id: true }
  });

  const row = await client.pullRequestReview.upsert({
    where: {
      repositoryId_githubReviewId: {
        repositoryId,
        githubReviewId: review.githubReviewId
      }
    },
    create: {
      organizationId,
      repositoryId,
      pullRequestId,
      githubReviewId: review.githubReviewId,
      authorId,
      state: review.state,
      body: review.body,
      commitId: review.commitId,
      htmlUrl: review.htmlUrl,
      submittedAt: review.submittedAt,
      remoteUpdatedAt: review.remoteUpdatedAt
    },
    update: {
      pullRequestId,
      authorId,
      state: review.state,
      body: review.body,
      commitId: review.commitId,
      htmlUrl: review.htmlUrl,
      submittedAt: review.submittedAt,
      remoteUpdatedAt: review.remoteUpdatedAt
    },
    select: { id: true }
  });

  if (authorId && !existing) {
    await recordContributorActivity(client, {
      organizationId,
      repositoryId,
      actorId: authorId,
      seenAt: review.submittedAt ?? new Date(),
      activity: { reviewsSubmitted: 1 }
    });
  }

  return row.id;
};

export interface UpsertReviewCommentInput {
  organizationId: string;
  repositoryId: string;
  pullRequestId: string;
  comment: NormalizedReviewComment;
}

export const upsertReviewComment = async (
  client: DbClient,
  input: UpsertReviewCommentInput
): Promise<string> => {
  const { organizationId, repositoryId, pullRequestId, comment } = input;
  const authorId = await upsertActorOrNull(client, comment.author);

  // The review may have been fetched separately; link only when the row exists
  // so a missing review never blocks the comment from being stored.
  let reviewId: string | null = null;
  if (comment.githubReviewId !== null) {
    const review = await client.pullRequestReview.findUnique({
      where: {
        repositoryId_githubReviewId: {
          repositoryId,
          githubReviewId: comment.githubReviewId
        }
      },
      select: { id: true }
    });

    reviewId = review?.id ?? null;
  }

  const existing = await client.pullRequestReviewComment.findUnique({
    where: {
      repositoryId_githubCommentId: {
        repositoryId,
        githubCommentId: comment.githubCommentId
      }
    },
    select: { id: true, remoteUpdatedAt: true }
  });

  if (
    existing &&
    comment.remoteUpdatedAt.getTime() < existing.remoteUpdatedAt.getTime()
  ) {
    return existing.id;
  }

  const row = await client.pullRequestReviewComment.upsert({
    where: {
      repositoryId_githubCommentId: {
        repositoryId,
        githubCommentId: comment.githubCommentId
      }
    },
    create: {
      organizationId,
      repositoryId,
      pullRequestId,
      reviewId,
      githubCommentId: comment.githubCommentId,
      authorId,
      body: comment.body,
      path: comment.path,
      line: comment.line,
      originalLine: comment.originalLine,
      side: comment.side,
      commitId: comment.commitId,
      inReplyToId: comment.inReplyToId,
      htmlUrl: comment.htmlUrl,
      remoteCreatedAt: comment.remoteCreatedAt,
      remoteUpdatedAt: comment.remoteUpdatedAt
    },
    update: {
      pullRequestId,
      reviewId,
      authorId,
      body: comment.body,
      path: comment.path,
      line: comment.line,
      originalLine: comment.originalLine,
      side: comment.side,
      commitId: comment.commitId,
      inReplyToId: comment.inReplyToId,
      htmlUrl: comment.htmlUrl,
      remoteUpdatedAt: comment.remoteUpdatedAt,
      deletedAt: null
    },
    select: { id: true }
  });

  if (authorId && !existing) {
    await recordContributorActivity(client, {
      organizationId,
      repositoryId,
      actorId: authorId,
      seenAt: comment.remoteCreatedAt,
      activity: { commentsCreated: 1 }
    });
  }

  return row.id;
};

export const tombstoneReviewComment = async (
  client: DbClient,
  input: { repositoryId: string; githubCommentId: bigint; deletedAt: Date }
): Promise<void> => {
  await client.pullRequestReviewComment.updateMany({
    where: {
      repositoryId: input.repositoryId,
      githubCommentId: input.githubCommentId
    },
    data: { deletedAt: input.deletedAt }
  });
};
