import type {
  GitHubActorType,
  IssueState,
  IssueStateReason,
  PullRequestReviewState,
  PullRequestState
} from "@backtrack/database";

import type {
  GitHubCommit,
  GitHubIssue,
  GitHubIssueComment,
  GitHubPullRequest,
  GitHubReview,
  GitHubReviewComment,
  GitHubUser
} from "./schemas.js";

/**
 * Pure GitHub-payload → domain-value mappers.
 *
 * No database access and no HTTP: these functions are trivially testable and
 * are shared by webhook processing and historical synchronization so both paths
 * produce byte-identical domain rows.
 */

export interface NormalizedActor {
  githubId: bigint;
  nodeId: string | null;
  login: string;
  avatarUrl: string | null;
  profileUrl: string | null;
  accountType: GitHubActorType;
}

/**
 * Bots are detected from GitHub's own signal (`type: "Bot"`), not from login
 * suffixes, because some humans legitimately end a login with `-bot`. The
 * `[bot]` login suffix is kept as a secondary signal.
 */
export const isBotUser = (user: GitHubUser): boolean =>
  user.type === "Bot" || user.login.endsWith("[bot]");

export const normalizeActor = (user: GitHubUser): NormalizedActor => ({
  githubId: BigInt(user.id),
  nodeId: user.node_id ?? null,
  login: user.login,
  avatarUrl: user.avatar_url ?? null,
  profileUrl: user.html_url ?? null,
  accountType: isBotUser(user)
    ? "BOT"
    : user.type === "Organization"
      ? "ORGANIZATION"
      : "USER"
});

export const normalizeActorOrNull = (
  user: GitHubUser | null | undefined
): NormalizedActor | null => (user ? normalizeActor(user) : null);

const parseDate = (value: string | null | undefined): Date | null => {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Throws rather than silently writing an invalid timestamp. */
const requireDate = (value: string | null | undefined, field: string): Date => {
  const parsed = parseDate(value);
  if (!parsed) {
    throw new Error(`GitHub payload is missing a valid ${field}`);
  }
  return parsed;
};

export const normalizeIssueState = (state: string): IssueState =>
  state === "closed" ? "CLOSED" : "OPEN";

export const normalizeStateReason = (
  reason: string | null | undefined
): IssueStateReason | null => {
  if (reason === "completed") {
    return "COMPLETED";
  }
  if (reason === "not_planned") {
    return "NOT_PLANNED";
  }
  if (reason === "reopened") {
    return "REOPENED";
  }
  return null;
};

export interface NormalizedIssue {
  githubIssueId: bigint;
  number: number;
  title: string;
  body: string | null;
  state: IssueState;
  stateReason: IssueStateReason | null;
  locked: boolean;
  commentsCount: number;
  htmlUrl: string;
  remoteCreatedAt: Date;
  remoteUpdatedAt: Date;
  remoteClosedAt: Date | null;
  author: NormalizedActor | null;
  assignees: NormalizedActor[];
  labels: {
    githubLabelId: bigint | null;
    name: string;
    description: string | null;
    color: string;
  }[];
  milestone: NormalizedMilestone | null;
  /** Present when this issue is actually a pull request. */
  isPullRequest: boolean;
}

export interface NormalizedMilestone {
  githubMilestoneId: bigint;
  number: number;
  title: string;
  description: string | null;
  state: string;
  dueOn: Date | null;
  remoteCreatedAt: Date;
  remoteUpdatedAt: Date;
  remoteClosedAt: Date | null;
}

export interface NormalizedLabel {
  githubLabelId: bigint | null;
  name: string;
  description: string | null;
  color: string;
}

export const normalizeLabel = (label: {
  id?: number;
  name: string;
  description?: string | null;
  color: string;
}): NormalizedLabel => ({
  githubLabelId: typeof label.id === "number" ? BigInt(label.id) : null,
  name: label.name,
  description: label.description ?? null,
  color: label.color
});

export const normalizeMilestone = (milestone: {
  id: number;
  number: number;
  title: string;
  description?: string | null;
  state: string;
  due_on?: string | null;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
}): NormalizedMilestone => ({
  githubMilestoneId: BigInt(milestone.id),
  number: milestone.number,
  title: milestone.title,
  description: milestone.description ?? null,
  state: milestone.state,
  dueOn: parseDate(milestone.due_on ?? null),
  remoteCreatedAt: requireDate(milestone.created_at, "milestone.created_at"),
  remoteUpdatedAt: requireDate(milestone.updated_at, "milestone.updated_at"),
  remoteClosedAt: parseDate(milestone.closed_at ?? null)
});

export const normalizeIssue = (issue: GitHubIssue): NormalizedIssue => {
  const assignees = issue.assignees ?? (issue.assignee ? [issue.assignee] : []);

  return {
    githubIssueId: BigInt(issue.id),
    number: issue.number,
    title: issue.title,
    body: issue.body ?? null,
    state: normalizeIssueState(issue.state),
    stateReason: normalizeStateReason(issue.state_reason),
    locked: issue.locked ?? false,
    commentsCount: issue.comments ?? 0,
    htmlUrl: issue.html_url,
    remoteCreatedAt: requireDate(issue.created_at, "issue.created_at"),
    remoteUpdatedAt: requireDate(issue.updated_at, "issue.updated_at"),
    remoteClosedAt: parseDate(issue.closed_at ?? null),
    author: normalizeActorOrNull(issue.user),
    assignees: assignees.map(normalizeActor),
    labels: (issue.labels ?? []).map(normalizeLabel),
    milestone: issue.milestone ? normalizeMilestone(issue.milestone) : null,
    isPullRequest: issue.pull_request !== undefined
  };
};

export interface NormalizedPullRequest {
  githubPullRequestId: bigint;
  number: number;
  draft: boolean;
  merged: boolean;
  mergedAt: Date | null;
  mergeCommitSha: string | null;
  baseRef: string;
  headRef: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  commitsCount: number;
  reviewCommentsCount: number;
  htmlUrl: string;
  requestedReviewers: NormalizedActor[];
}

export const normalizePullRequestState = (
  pr: Pick<GitHubPullRequest, "state" | "merged" | "merged_at">
): PullRequestState => {
  if (pr.merged === true || pr.merged_at) {
    return "MERGED";
  }

  return pr.state === "closed" ? "CLOSED" : "OPEN";
};

export const normalizePullRequest = (
  pr: GitHubPullRequest
): NormalizedPullRequest => ({
  githubPullRequestId: BigInt(pr.id),
  number: pr.number,
  draft: pr.draft ?? false,
  merged: pr.merged === true || Boolean(pr.merged_at),
  mergedAt: parseDate(pr.merged_at ?? null),
  mergeCommitSha: pr.merge_commit_sha ?? null,
  baseRef: pr.base.ref,
  headRef: pr.head.ref,
  additions: pr.additions ?? 0,
  deletions: pr.deletions ?? 0,
  changedFiles: pr.changed_files ?? 0,
  commitsCount: pr.commits ?? 0,
  reviewCommentsCount: pr.review_comments ?? 0,
  htmlUrl: pr.html_url,
  requestedReviewers: (pr.requested_reviewers ?? []).map(normalizeActor)
});

export interface NormalizedIssueComment {
  githubCommentId: bigint;
  body: string;
  htmlUrl: string;
  remoteCreatedAt: Date;
  remoteUpdatedAt: Date;
  author: NormalizedActor | null;
}

export const normalizeIssueComment = (
  comment: GitHubIssueComment
): NormalizedIssueComment => ({
  githubCommentId: BigInt(comment.id),
  body: comment.body ?? "",
  htmlUrl: comment.html_url,
  remoteCreatedAt: requireDate(comment.created_at, "comment.created_at"),
  remoteUpdatedAt: requireDate(comment.updated_at, "comment.updated_at"),
  author: normalizeActorOrNull(comment.user)
});

export const normalizeReviewState = (
  state: string
): PullRequestReviewState => {
  switch (state.toLowerCase()) {
    case "approved":
      return "APPROVED";
    case "changes_requested":
      return "CHANGES_REQUESTED";
    case "dismissed":
      return "DISMISSED";
    case "pending":
      return "PENDING";
    default:
      return "COMMENTED";
  }
};

export interface NormalizedReview {
  githubReviewId: bigint;
  state: PullRequestReviewState;
  body: string | null;
  commitId: string | null;
  htmlUrl: string | null;
  submittedAt: Date | null;
  remoteUpdatedAt: Date | null;
  author: NormalizedActor | null;
}

export const normalizeReview = (review: GitHubReview): NormalizedReview => ({
  githubReviewId: BigInt(review.id),
  state: normalizeReviewState(review.state),
  body: review.body ?? null,
  commitId: review.commit_id ?? null,
  htmlUrl: review.html_url ?? null,
  submittedAt: parseDate(review.submitted_at ?? null),
  remoteUpdatedAt: parseDate(review.submitted_at ?? null),
  author: normalizeActorOrNull(review.user)
});

export interface NormalizedReviewComment {
  githubCommentId: bigint;
  body: string;
  path: string | null;
  line: number | null;
  originalLine: number | null;
  side: string | null;
  commitId: string | null;
  inReplyToId: string | null;
  githubReviewId: bigint | null;
  htmlUrl: string;
  remoteCreatedAt: Date;
  remoteUpdatedAt: Date;
  author: NormalizedActor | null;
}

export const normalizeReviewComment = (
  comment: GitHubReviewComment
): NormalizedReviewComment => ({
  githubCommentId: BigInt(comment.id),
  body: comment.body ?? "",
  path: comment.path ?? null,
  line: comment.line ?? null,
  originalLine: comment.original_line ?? null,
  side: comment.side ?? null,
  commitId: comment.commit_id ?? null,
  inReplyToId:
    typeof comment.in_reply_to_id === "number"
      ? String(comment.in_reply_to_id)
      : null,
  githubReviewId:
    typeof comment.pull_request_review_id === "number"
      ? BigInt(comment.pull_request_review_id)
      : null,
  htmlUrl: comment.html_url,
  remoteCreatedAt: requireDate(comment.created_at, "review_comment.created_at"),
  remoteUpdatedAt: requireDate(comment.updated_at, "review_comment.updated_at"),
  author: normalizeActorOrNull(comment.user)
});

export interface NormalizedCommit {
  sha: string;
  message: string;
  htmlUrl: string;
  authoredAt: Date | null;
  committedAt: Date;
  author: NormalizedActor | null;
  committer: NormalizedActor | null;
}

export const normalizeCommit = (commit: GitHubCommit): NormalizedCommit => ({
  sha: commit.sha,
  // Truncate defensively: commit bodies can be megabytes of text.
  message: commit.commit.message.slice(0, 8_000),
  htmlUrl: commit.html_url,
  authoredAt: parseDate(commit.commit.author?.date ?? null),
  committedAt:
    parseDate(commit.commit.committer?.date ?? null) ??
    parseDate(commit.commit.author?.date ?? null) ??
    new Date(0),
  author: normalizeActorOrNull(commit.author),
  committer: normalizeActorOrNull(commit.committer)
});

/**
 * Push-payload commit normalization.
 *
 * The push payload carries git identities (name/email/username) rather than
 * numeric GitHub ids, so no `GitHubActor` can be created from it. The rows are
 * stored keyed on the sha and enriched later by reconciliation, which resolves
 * the commit author through the REST API.
 */
export interface NormalizedPushCommit {
  sha: string;
  message: string;
  htmlUrl: string;
  authoredAt: Date | null;
  committedAt: Date;
  authorLogin: string | null;
}

export const normalizePushCommit = (input: {
  id: string;
  message: string;
  timestamp?: string | null;
  url?: string;
  author?: {
    username?: string | null;
    name?: string;
    date?: string | null;
  } | null;
}): NormalizedPushCommit => {
  const committedAt =
    parseDate(input.timestamp ?? null) ??
    parseDate(input.author?.date ?? null) ??
    new Date(0);

  return {
    sha: input.id,
    // Commits can carry very large messages; bound what we persist.
    message: input.message.slice(0, 8_000),
    htmlUrl:
      input.url ??
      `https://github.com/commit/${input.id}`,
    authoredAt: parseDate(input.author?.date ?? null) ?? committedAt,
    committedAt,
    authorLogin: input.author?.username ?? null
  };
};
