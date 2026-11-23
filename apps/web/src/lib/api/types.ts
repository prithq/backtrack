/**
 * Wire types for the existing Backtrack API.
 *
 * The server returns `{ success: true, data }` or
 * `{ success: false, message, code }`. These interfaces describe the fields the
 * interface reads, using the exact serialized shapes: dates are ISO strings and
 * BigInt values are decimal strings.
 *
 * Keep this file in step with `apps/server/src/github/query.ts`,
 * `apps/server/src/github/repositories.ts`, and
 * `apps/server/src/github/installations.ts`.
 */

export interface ApiEnvelope<T> {
  success: true;
  data: T;
}

export interface ApiErrorBody {
  success: false;
  message: string;
  code: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  createdAt: string;
  memberRole?: string;
  memberRoles?: string[];
}

export type RepositoryAvailability = "AVAILABLE" | "SUSPENDED" | "REMOVED";

export interface Repository {
  id: string;
  githubRepositoryId: string;
  installationId: string;
  organizationId: string;
  name: string;
  fullName: string;
  ownerLogin: string;
  defaultBranch: string;
  isPrivate: boolean;
  isArchived: boolean;
  htmlUrl: string;
  isActive: boolean;
  availability: RepositoryAvailability;
  availableAt: string | null;
  removedAt: string | null;
  wasActiveBeforeRemoval: boolean;
  lastSyncedAt: string | null;
  lastSuccessfulSyncAt: string | null;
  syncCheckpointAt: string | null;
  reconcileAttemptedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MetricSnapshot {
  id: string;
  organizationId: string;
  repositoryId: string;
  snapshotDate: string;
  window: string;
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
  contributorActivityDistribution: unknown;
  calculatedAt: string;
}

export interface MetricHistory {
  repositoryId: string;
  window: string;
  snapshots: MetricSnapshot[];
}

export interface ActorRef {
  login: string;
  avatarUrl: string | null;
}

export interface RepositoryLabelRef {
  label: {
    name: string;
    color: string | null;
  };
}

export interface IssueListItem {
  id: string;
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  stateReason: string | null;
  locked: boolean;
  commentsCount: number;
  htmlUrl: string;
  remoteCreatedAt: string;
  remoteUpdatedAt: string;
  remoteClosedAt: string | null;
  githubIssueId: string;
  author: (ActorRef & { accountType: string }) | null;
  assignees: { actor: ActorRef }[];
  labels: RepositoryLabelRef[];
  milestone: { title: string; state: string; dueOn: string | null } | null;
  pullRequest: { id: string; draft: boolean; merged: boolean } | null;
}

export interface PullRequestListItem {
  id: string;
  githubPullRequestId: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  draft: boolean;
  merged: boolean;
  mergedAt: string | null;
  baseRef: string;
  headRef: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  commitsCount: number;
  reviewCommentsCount: number;
  htmlUrl: string;
  remoteCreatedAt: string;
  remoteUpdatedAt: string;
  author: (ActorRef & { accountType: string }) | null;
  issue: {
    id: string;
    number: number;
    title: string;
    commentsCount: number;
    labels: RepositoryLabelRef[];
  };
}

export interface ContributorListItem {
  firstSeenAt: string;
  lastSeenAt: string;
  issuesOpened: number;
  pullRequestsOpened: number;
  reviewsSubmitted: number;
  commentsCreated: number;
  commitsAuthored: number;
  actor: {
    githubId: string;
    login: string;
    avatarUrl: string | null;
    accountType: string;
  };
}

export interface ActivityItem {
  kind:
    | "issue_opened"
    | "issue_closed"
    | "pull_request_opened"
    | "pull_request_merged"
    | "comment"
    | "review";
  occurredAt: string;
  repositoryId: string;
  actorLogin: string | null;
  actorId: string | null;
  subject: {
    type: "issue" | "pull_request" | "comment" | "review";
    id: string;
    number: number | null;
    title: string | null;
    url: string | null;
  };
}

export interface SyncRun {
  id: string;
  type: "INITIAL" | "INCREMENTAL" | "RECONCILIATION" | "MANUAL";
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  phase: string;
  startedAt: string | null;
  completedAt: string | null;
  lastSuccessfulCheckpoint: string | null;
  issuesSynced: number;
  pullRequestsSynced: number;
  commentsSynced: number;
  reviewsSynced: number;
  reviewCommentsSynced: number;
  commitsSynced: number;
  error: string | null;
  createdAt: string;
}

export interface Installation {
  id: string;
  githubInstallationId: string;
  organizationId: string;
  accountLogin: string;
  accountType: "USER" | "ORGANIZATION";
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  createdAt: string;
}

export interface InstallStart {
  installUrl: string;
  expiresAt: string;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  emailVerified: boolean;
}

export interface AuthSession {
  user: AuthUser;
  session: {
    id: string;
    token: string;
    userId: string;
    expiresAt: string;
    activeOrganizationId: string | null;
  };
}

export interface OrganizationMember {
  id: string;
  userId: string;
  role: string;
  createdAt: string;
  user: {
    id: string;
    name: string;
    email: string;
    image: string | null;
  };
}

export interface OrganizationDetail extends Workspace {
  members?: OrganizationMember[];
  invitations?: unknown[];
}

export type MetricWindow = "7d" | "30d" | "90d" | "all";
export type SyncType = "FULL" | "INCREMENTAL" | "RECONCILIATION";
