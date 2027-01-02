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
  verified: boolean;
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

// ---------------------------------------------------------------------------
// Maintenance intelligence DTOs
//
// Mirrors apps/server/src/intelligence/types.ts. Keep the shapes in step; the
// backend is the authority and the frontend must not recompute the score.
// ---------------------------------------------------------------------------

export type HealthLabel = "Healthy" | "Steady" | "Strained" | "At risk";
export type HealthStatus = "ready" | "partial" | "stale" | "empty";
export type RepositoryState = "current" | "paused" | "removed" | "never-synced";
export type HealthComponentKey = "triage" | "response" | "review" | "backlog";

export interface HealthComponent {
  key: HealthComponentKey;
  label: string;
  score: number | null;
  weight: number;
  weightBasisPoints: number;
  definition: string;
  available: boolean;
}

export interface HealthEvidence {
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
}

export interface HealthAssessment {
  score: number;
  label: HealthLabel;
  components: HealthComponent[];
  weighted: number;
  confidence: number;
  evidence: HealthEvidence;
  snapshotDate: string;
  calculatedAt: string;
}

export interface HealthHistoryPoint {
  date: string;
  label: string;
  score: number;
  labelText: HealthLabel;
  confidence: number;
}

export type HealthWarningCode =
  | "NO_SNAPSHOT"
  | "STALE_SNAPSHOT"
  | "PARTIAL_SIGNALS"
  | "EMPTY_REPOSITORY"
  | "REPOSITORY_PAUSED"
  | "REPOSITORY_REMOVED"
  | "NEVER_SYNCED"
  | "REPOSITORY_METADATA_STALE";

export interface HealthWarning {
  code: HealthWarningCode;
  message: string;
}

export interface HealthDataQuality {
  latestSnapshotDate: string | null;
  snapshotAgeDays: number | null;
  staleAfterDays: number;
  isStale: boolean;
  confidence: number;
  missingSignals: HealthComponentKey[];
}

export interface HealthRepositoryRef {
  id: string;
  name: string;
  fullName: string;
  state: RepositoryState;
  availability: string;
  isActive: boolean;
  lastSuccessfulSyncAt: string | null;
}

export interface HealthMetadata {
  version: string;
  weights: { key: HealthComponentKey; weight: number; weightBasisPoints: number }[];
  targets: {
    firstResponseSeconds: number;
    firstReviewSeconds: number;
    staleSnapshotAfterDays: number;
  };
  thresholds: { label: HealthLabel; minimumScore: number }[];
  definitions: Record<HealthComponentKey, string>;
  limitations: string[];
}

export interface RepositoryHealth {
  repository: HealthRepositoryRef;
  window: "30d" | "90d" | "all";
  generatedAt: string;
  status: HealthStatus;
  latest: HealthAssessment | null;
  history: HealthHistoryPoint[];
  dataQuality: HealthDataQuality;
  warnings: HealthWarning[];
  metadata: HealthMetadata;
}

export interface WorkspaceHealthRepository {
  repository: HealthRepositoryRef;
  status: HealthStatus;
  score: number | null;
  label: HealthLabel | null;
  confidence: number;
  openIssues: number;
  openPullRequests: number;
  staleOpenIssues: number;
  warnings: HealthWarningCode[];
}

export interface WorkspaceHealth {
  organizationId: string;
  generatedAt: string;
  status: "ready" | "partial" | "empty";
  repositories: WorkspaceHealthRepository[];
  summary: {
    totalRepositories: number;
    scoredRepositories: number;
    emptyRepositories: number;
    staleRepositories: number;
    partialRepositories: number;
    medianScore: number | null;
    meanScore: number | null;
    openIssues: number;
    openPullRequests: number;
    labelCounts: Record<HealthLabel, number>;
  };
  metadata: HealthMetadata;
}

export type AttentionSeverity = "now" | "soon" | "watch";
export type AttentionKind = "issue" | "pull";

export interface AttentionReason {
  code: string;
  message: string;
  observedDays: number;
  thresholdDays: number;
}

export interface AttentionItem {
  id: string;
  kind: AttentionKind;
  number: number;
  title: string;
  htmlUrl: string;
  repository: { id: string; name: string; fullName: string };
  ageDays: number;
  severity: AttentionSeverity;
  reason: AttentionReason;
  matchedRules: string[];
  assignee: string | null;
  label: string | null;
}

export interface AttentionRule {
  code: string;
  severity: AttentionSeverity;
  thresholdDays: number;
  appliesTo: AttentionKind;
  description: string;
}

export interface AttentionSummary {
  total: number;
  returned: number;
  now: number;
  soon: number;
  watch: number;
  issues: number;
  pulls: number;
  repositories: number;
}

export interface AttentionScan {
  repositoriesScanned: number;
  issuesScanned: number;
  pullsScanned: number;
  truncated: boolean;
}

export interface RepositoryAttention {
  repository: { id: string; name: string; fullName: string };
  generatedAt: string;
  items: AttentionItem[];
  summary: AttentionSummary;
  scan: AttentionScan;
  rules: AttentionRule[];
}

export interface WorkspaceAttention {
  organizationId: string;
  generatedAt: string;
  items: AttentionItem[];
  summary: AttentionSummary;
  scan: AttentionScan;
  rules: AttentionRule[];
}

export interface IntelligenceMetadata {
  health: HealthMetadata;
  attention: {
    version: string;
    rules: AttentionRule[];
    ordering: string[];
  };
}

export interface ReconciliationRepository {
  id: string;
  name: string;
  fullName: string;
  isActive: boolean;
  availability: string;
  lastSyncedAt: string | null;
  lastSuccessfulSyncAt: string | null;
  metadataStale: boolean;
  initialSyncIncomplete: boolean;
  unavailable: boolean;
}

export interface InstallationReconciliation {
  installation: {
    id: string;
    accountLogin: string;
    accountType: string;
    status: string;
    createdAt: string;
  };
  generatedAt: string;
  staleAfterHours: number;
  summary: {
    repositories: number;
    active: number;
    available: number;
    suspended: number;
    removed: number;
    metadataStale: number;
    initialSyncIncomplete: number;
  };
  repositories: ReconciliationRepository[];
  recommendedAction: "none" | "reconcile" | "sync";
  notes: string[];
}

// ---------------------------------------------------------------------------
// Write-safe triage actions
// ---------------------------------------------------------------------------

export type ActionCode =
  | "issue.close"
  | "issue.reopen"
  | "issue.assign"
  | "issue.unassign"
  | "issue.add_label"
  | "issue.remove_label"
  | "pull.close"
  | "pull.reopen";

export type ActionTargetType = "issue" | "pull_request";
export type ActionStatus = "pending" | "running" | "succeeded" | "failed";

export interface ActionCapability {
  action: ActionCode;
  label: string;
  available: boolean;
  reason: string | null;
  reversible: boolean;
}

export interface ActionCapabilities {
  repository: { id: string; name: string; fullName: string };
  installation: {
    status: string;
    permissionsKnown: boolean;
    permissionsStale: boolean;
    permissionsUpdatedAt: string | null;
    permissions: Record<string, string>;
  };
  requiredPermission: string;
  actions: ActionCapability[];
}

export interface ActionRecord {
  id: string;
  status: ActionStatus;
  action: ActionCode;
  label: string;
  targetType: ActionTargetType;
  repository: { id: string; name: string; fullName: string };
  target: {
    issueId: string;
    number: number;
    title: string;
    htmlUrl: string;
    stateAtRequest: "open" | "closed" | "merged";
  };
  actor: { id: string; name: string | null };
  request: { login?: string; label?: string };
  expectedState: string | null;
  expectedUpdatedAt: string | null;
  result: {
    state?: "open" | "closed";
    login?: string;
    label?: string;
    noop?: boolean;
  } | null;
  error: { code: string; message: string } | null;
  reversible: boolean;
  undoOfActionId: string | null;
  undoneByActionId: string | null;
  undoAvailable: boolean;
  batchId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ActionRequest {
  action: ActionCode;
  targetType: ActionTargetType;
  number: number;
  login?: string;
  label?: string;
  expectedState?: "open" | "closed" | "merged";
  expectedUpdatedAt?: string;
}

export interface ActionList {
  items: ActionRecord[];
  hasMore: boolean;
}

// ---------------------------------------------------------------------------
// Saved views, action history, and bulk triage
// ---------------------------------------------------------------------------

export type SavedViewSurface = "issues" | "pull_requests";
export type SavedViewVisibility = "personal" | "workspace";
export type SavedViewSort = "updated_desc" | "created_desc" | "created_asc";

export interface SavedViewFilters {
  state?: string;
  search?: string;
  label?: string;
  author?: string;
  assignee?: string;
  draft?: "true" | "false";
  base?: string;
  repositoryIds?: string[];
  sort?: SavedViewSort;
}

export interface SavedView {
  id: string;
  name: string;
  description: string | null;
  surface: SavedViewSurface;
  visibility: SavedViewVisibility;
  repository: { id: string; name: string; fullName: string } | null;
  filters: SavedViewFilters;
  owner: { id: string; name: string | null };
  isDefault: boolean;
  canEdit: boolean;
  canDelete: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SavedViewList {
  items: SavedView[];
  defaultViewId: string | null;
}

export interface WorkspaceActionList {
  items: ActionRecord[];
  hasMore: boolean;
  total: number;
}

export interface BulkTarget {
  number: number;
  expectedState?: "open" | "closed" | "merged";
  expectedUpdatedAt?: string;
}

export type BulkActionCode =
  | "issue.close"
  | "issue.reopen"
  | "issue.assign"
  | "issue.unassign"
  | "issue.add_label"
  | "issue.remove_label";

export interface BulkActionRequest {
  action: BulkActionCode;
  targets: BulkTarget[];
  login?: string;
  label?: string;
}

export interface BulkPreview {
  action: BulkActionCode;
  items: {
    number: number;
    status: "eligible" | "skipped";
    reason: string | null;
    currentState: "open" | "closed" | "merged" | null;
  }[];
  summary: { eligible: number; skipped: number; rateLimitRemaining: number };
}

export interface BulkResult {
  action: BulkActionCode;
  items: {
    number: number;
    status: "queued" | "replayed" | "skipped";
    actionId: string | null;
    action: ActionRecord | null;
    reason: string | null;
  }[];
  summary: { queued: number; replayed: number; skipped: number };
}

// ---------------------------------------------------------------------------
// In-app notifications
// ---------------------------------------------------------------------------

export type NotificationCategory =
  | "action_completion"
  | "github_activity"
  | "maintenance_attention";

export type NotificationReadState = "all" | "unread" | "read";

export interface NotificationRepository {
  id: string;
  name: string;
  fullName: string;
  availability: string;
  isArchived: boolean;
  htmlUrl: string;
}

export interface NotificationIssue {
  id: string;
  kind: "issue" | "pull_request";
  number: number;
  title: string;
  htmlUrl: string;
  state: string;
}

export interface NotificationAction {
  id: string;
  status: ActionStatus;
  targetNumber: number;
  targetTitle: string;
}

export interface NotificationMetadata {
  targetNumber?: number;
  targetTitle?: string;
  targetUrl?: string;
  targetKind?: "issue" | "pull_request" | "batch";
  actionLabel?: string;
  actorLogin?: string | null;
  outcome?: "succeeded" | "failed";
  batchId?: string;
  requested?: number;
  succeeded?: number;
  failed?: number;
  skipped?: number;
  reasonCode?: string;
  transition?: "became_now" | "resolved";
}

export interface NotificationRecord {
  id: string;
  category: NotificationCategory;
  type: string;
  title: string;
  body: string;
  read: boolean;
  readAt: string | null;
  createdAt: string;
  repository: NotificationRepository | null;
  issue: NotificationIssue | null;
  action: NotificationAction | null;
  metadata: NotificationMetadata | null;
}

export interface NotificationList {
  items: NotificationRecord[];
  nextCursor: string | null;
}

export interface NotificationPreference {
  category: NotificationCategory;
  enabled: boolean;
  isDefault: boolean;
  updatedAt: string | null;
}

export interface NotificationPreferences {
  categories: NotificationPreference[];
}

export interface NotificationReadResult {
  id: string;
  read: true;
  readAt: string;
  unreadCount: number;
}

export interface NotificationReadAllResult {
  updated: number;
  unreadCount: number;
}

export interface NotificationDismissResult {
  id: string;
  dismissedAt: string;
  unreadCount: number;
}

// ---------------------------------------------------------------------------
// Maintenance inbox
//
// The inbox is a server-owned reading. The client never computes priority or
// authorization; it only renders the items, filter state, and personal workflow.
// ---------------------------------------------------------------------------

export type InboxSection = "needs_attention" | "up_next" | "watch";
export type InboxWorkflowState = "active" | "deferred" | "dismissed";
export type InboxItemKind = "issue" | "pull";

export interface InboxItemReason extends AttentionReason {
  severity: AttentionSeverity;
}

export interface InboxItem {
  id: string;
  kind: InboxItemKind;
  number: number;
  title: string;
  htmlUrl: string;
  repository: {
    id: string;
    name: string;
    fullName: string;
    availability: RepositoryAvailability;
    isActive: boolean;
    isArchived: boolean;
    installationStatus: string;
  };
  section: InboxSection;
  severity: AttentionSeverity;
  reason: AttentionReason;
  reasons: InboxItemReason[];
  ageDays: number;
  assignee: string | null;
  assignees: string[];
  labels: string[];
  state: "open" | "closed" | "merged";
  remoteUpdatedAt: string;
  suggestedAction: {
    code: string;
    label: string;
    href: string | null;
  };
  signals: InboxSignal[];
  workflow: {
    state: InboxWorkflowState;
    deferUntil: string | null;
    dismissedReason: string | null;
    updatedAt: string | null;
  };
}

export type IntelligenceConfidence = "high" | "moderate" | "low";
export type IntelligenceCertainty = "observed" | "deterministic" | "inference";

export type InboxSignalKind =
  | "needs_context"
  | "first_contribution"
  | "waiting_for_maintainer"
  | "waiting_for_contributor"
  | "waiting_for_review"
  | "awaiting_information"
  | "blocked"
  | "exempt";

export interface InboxSignal {
  kind: InboxSignalKind;
  label: string;
  confidence: IntelligenceConfidence;
}

export interface IntelligenceEvidence {
  label: string;
  detail: string;
  source:
    | "issue"
    | "pull_request"
    | "comment"
    | "review"
    | "repository"
    | "derived"
    | "decision";
}

export interface QualityFinding {
  code: string;
  title: string;
  summary: string;
  whyItMatters: string;
  suggestedAction: string;
  evidence: IntelligenceEvidence[];
  confidence: IntelligenceConfidence;
  certainty: IntelligenceCertainty;
  status: "open" | "dismissed" | "not_applicable";
  reconsidered: boolean;
  evidenceSignature: string;
  canFeedback: boolean;
}

export interface QualityAssessment {
  status:
    | "ready_for_review"
    | "missing_context"
    | "needs_clarification"
    | "insufficient_information"
    | "unknown";
  summary: string;
  issueType:
    | "bug"
    | "enhancement"
    | "documentation"
    | "question"
    | "security"
    | "unknown";
  isDraft: boolean;
  typeEvidence: IntelligenceEvidence[];
  findings: QualityFinding[];
  dismissedCount: number;
  limitations: string[];
}

export type RelationshipType =
  | "potential_duplicate"
  | "same_underlying_bug"
  | "related"
  | "possible_resolution"
  | "follow_up";

export interface RelationshipCandidate {
  key: string;
  type: RelationshipType;
  candidate: {
    id: string;
    kind: "issue" | "pull";
    number: number;
    title: string;
    state: string;
    htmlUrl: string;
    repository: { id: string; name: string; fullName: string };
  };
  summary: string;
  evidence: IntelligenceEvidence[];
  confidence: IntelligenceConfidence;
  certainty: IntelligenceCertainty;
  status: "suggested" | "confirmed_duplicate" | "related" | "dismissed";
  reconsidered: boolean;
  evidenceSignature: string;
  canFeedback: boolean;
}

export type StalenessState =
  | "waiting_for_maintainer"
  | "waiting_for_contributor"
  | "waiting_for_review"
  | "blocked"
  | "awaiting_information"
  | "potentially_abandoned"
  | "recently_active"
  | "exempt"
  | "resolved"
  | "unknown";

export interface StalenessAssessment {
  state: StalenessState;
  label: string;
  summary: string;
  confidence: IntelligenceConfidence;
  certainty: IntelligenceCertainty;
  waitingSinceDays: number | null;
  lastEvent: {
    at: string;
    actorLogin: string | null;
    kind: "created" | "comment" | "review" | "review_comment";
    summary: string;
  } | null;
  lastResponse: {
    at: string;
    actorLogin: string | null;
    kind: "created" | "comment" | "review" | "review_comment";
    summary: string;
  } | null;
  exemption: { code: string; label: string; reason: string } | null;
  evidence: IntelligenceEvidence[];
  override: {
    value: StalenessState | "auto";
    note: string | null;
    actor: { id: string; name: string | null } | null;
    updatedAt: string;
  } | null;
  canOverride: boolean;
}

export interface ContributorContext {
  author: { login: string; accountType: string } | null;
  isFirstTimeContributor: boolean | null;
  priorContributions: number | null;
  firstResponseDays: number | null;
  awaitingFirstResponse: boolean | null;
  evidence: IntelligenceEvidence[];
  limitations: string[];
}

export interface ReviewContext {
  requestedReviewers: string[];
  reviewState:
    | "none"
    | "pending"
    | "approved"
    | "changes_requested"
    | "commented"
    | "mixed";
  reviewsCount: number;
  firstReviewDays: number | null;
  evidence: IntelligenceEvidence[];
}

export interface ItemIntelligence {
  version: string;
  generatedAt: string;
  organizationId: string;
  item: {
    id: string;
    kind: "issue" | "pull";
    number: number;
    title: string;
    htmlUrl: string;
    state: string;
    repository: { id: string; name: string; fullName: string };
  };
  quality: QualityAssessment;
  relationships: RelationshipCandidate[];
  staleness: StalenessAssessment;
  contributor: ContributorContext;
  review: ReviewContext;
  limitations: string[];
}

export type IntelligenceDecisionKind = "FINDING" | "RELATIONSHIP" | "STALENESS";

export type IntelligenceDecisionValue =
  | "DISMISSED"
  | "NOT_APPLICABLE"
  | "CONFIRMED_DUPLICATE"
  | "RELATED"
  | "EXEMPT"
  | "BLOCKED"
  | "WAITING_FOR_MAINTAINER"
  | "WAITING_FOR_CONTRIBUTOR"
  | "WAITING_FOR_REVIEW"
  | "AWAITING_INFORMATION"
  | "UNKNOWN"
  | "AUTO";

export interface IntelligenceDecisionInput {
  kind: IntelligenceDecisionKind;
  key: string;
  relatedIssueId?: string;
  value: IntelligenceDecisionValue;
  note?: string;
  evidenceSignature?: string;
}

export interface IntelligenceDecision {
  id: string;
  issueId: string;
  relatedIssueId: string | null;
  kind: IntelligenceDecisionKind;
  key: string;
  value: IntelligenceDecisionValue;
  note: string | null;
  evidenceSignature: string;
  actorUserId: string;
  actorName: string | null;
  createdAt: string;
}

export interface WorkspaceInsight {
  type:
    | "first_response"
    | "review_bottleneck"
    | "waiting_review"
    | "missing_context"
    | "unanswered_feedback";
  title: string;
  summary: string;
  recommendation: string;
  evidence: IntelligenceEvidence[];
  confidence: IntelligenceConfidence;
  certainty: IntelligenceCertainty;
  count: number;
  examples: {
    id: string;
    kind: "issue" | "pull";
    number: number;
    title: string;
    repository: string;
    htmlUrl: string;
  }[];
}

export interface WorkspaceInsights {
  version: string;
  generatedAt: string;
  organizationId: string;
  repositoryId: string | null;
  insights: WorkspaceInsight[];
  scanned: {
    openIssues: number;
    openPullRequests: number;
    truncated: boolean;
  };
  limitations: string[];
}

export interface InboxSummary {
  totalActive: number;
  needsAttention: number;
  upNext: number;
  watch: number;
  deferred: number;
  dismissed: number;
}

export interface InboxPage {
  organizationId: string;
  generatedAt: string;
  items: InboxItem[];
  nextCursor: string | null;
  summary: InboxSummary;
  summaryComplete: boolean;
  capabilities: Record<string, ActionCapabilities>;
  repositories: {
    id: string;
    name: string;
    fullName: string;
    isActive: boolean;
    availability: RepositoryAvailability;
  }[];
  scan: {
    repositoriesScanned: number;
    issuesScanned: number;
    pullsScanned: number;
    truncated: boolean;
  };
  metadata: {
    version: string;
    ordering: string[];
    limitations: string[];
  };
}

export interface InboxSession {
  since: string;
  itemsReviewed: number;
  actionsCompleted: number;
  actionsPending: number;
  actionsFailed: number;
  itemsDeferred: number;
  itemsDismissed: number;
}

export interface InboxDeferInput {
  until: "later_today" | "tomorrow" | "next_week" | "custom";
  date?: string;
}

// ---------------------------------------------------------------------------
// Stage 11: repository policy and shadow-mode evaluation
// ---------------------------------------------------------------------------

export type PolicyStatus =
  | "not_synced"
  | "valid"
  | "invalid"
  | "missing"
  | "permission_required"
  | "unavailable";

export type PolicyMode = "shadow" | "disabled";
export type PolicyTrustLevel = "observe" | "suggest" | "act_with_undo" | "act";
export type PolicyRuleStatus =
  | "matched"
  | "not_matched"
  | "insufficient_evidence"
  | "blocked"
  | "disabled";
export type PolicyExecutionEligibility =
  | "none"
  | "maintainer_approval"
  | "blocked";

export interface PolicyRevisionSummary {
  id: string;
  status: "valid" | "invalid";
  contentSha: string;
  commitSha: string | null;
  schemaVersion: number | null;
  mode: PolicyMode | null;
  sourceBytes: number;
  validationVersion: string;
  errors: { path: string; message: string; code: string }[];
  createdAt: string;
}

export interface PolicyRuleSummary {
  id: string;
  description: string;
  enabled: boolean;
  trust: PolicyTrustLevel;
  condition: string;
  action: { type: string; label: string; login: string | null } | null;
}

export interface RepositoryPolicy {
  repository: { id: string; name: string; fullName: string; defaultBranch: string };
  status: PolicyStatus;
  sourcePath: string;
  sourceBranch: string;
  mode: PolicyMode | null;
  defaults: { trust: PolicyTrustLevel } | null;
  rules: PolicyRuleSummary[];
  revision: PolicyRevisionSummary | null;
  lastValidRevision: PolicyRevisionSummary | null;
  revisions: PolicyRevisionSummary[];
  active: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  stale: boolean;
  source: string | null;
  lastValidSource: string | null;
  validationErrors: { path: string; message: string; code: string }[];
  permissions: {
    known: boolean;
    contentsRead: boolean;
    issuesWrite: boolean;
    permissionsUpdatedAt: string | null;
  };
  safety: {
    version: string;
    shadowOnly: true;
    autonomousExecutionEnabled: false;
    maximumEffectivePermission: "suggest";
    limitations: string[];
  };
}

export interface PolicyValidationResponse {
  valid: boolean;
  errors: { path: string; message: string; code: string }[];
  summary: {
    mode: PolicyMode;
    defaults: { trust: PolicyTrustLevel };
    ruleCount: number;
    rules: PolicyRuleSummary[];
  } | null;
}

export interface PolicyConditionResult {
  condition: string;
  matched: boolean | null;
  detail: string;
}

export interface PolicyEvidenceRef {
  source: "resource" | "quality" | "staleness" | "relationship";
  ref: string;
  detail: string;
}

export interface PolicyActionSafety {
  registered: boolean;
  permissionGranted: boolean;
  targetSupported: boolean;
  reversible: boolean;
  automaticExecutionSupported: false;
  humanApprovalRequired: true;
  effectivePermission: "observe" | "suggest";
  executionEligibility: PolicyExecutionEligibility;
  blockedReasons: string[];
  simulationOnly: boolean;
}

export interface PolicyRuleResult {
  ruleId: string;
  description: string;
  enabled: boolean;
  index: number;
  status: PolicyRuleStatus;
  matched: boolean;
  conditions: PolicyConditionResult[];
  evidenceRefs: PolicyEvidenceRef[];
  /** Present on newer evaluations; older stored results can omit it. */
  evidenceSignature?: string;
  configuredTrust: PolicyTrustLevel;
  effectivePermission: "observe" | "suggest";
  executionEligibility: PolicyExecutionEligibility;
  proposedAction: {
    type: string;
    label: string;
    login: string | null;
    target: string | null;
  } | null;
  actionSafety: PolicyActionSafety | null;
  simulated: boolean;
  executed: false;
  blockedReasons: string[];
  reason: string;
  policyRevisionId: string;
  policySchemaVersion: number;
}

export interface PolicyEvaluation {
  id: string;
  runId: string;
  evaluatedAt: string;
  resource: {
    id: string;
    kind: "issue" | "pull";
    number: number;
    title: string;
    htmlUrl: string;
  };
  policyRevision: {
    id: string;
    contentSha: string;
    commitSha: string | null;
    schemaVersion: number;
  };
  status: "evaluated" | "partial" | "failed";
  matched: boolean;
  simulated: boolean;
  executed: false;
  rulesEvaluated: number;
  matchedCount: number;
  insufficientCount: number;
  rules: PolicyRuleResult[];
}

export interface PolicyEvaluationRun {
  id: string;
  repositoryId: string;
  policyRevision: {
    id: string;
    contentSha: string;
    commitSha: string | null;
    schemaVersion: number;
  };
  trigger: "manual" | "sync" | "schedule";
  status: "completed" | "partial" | "failed";
  evaluatedCount: number;
  matchedCount: number;
  simulatedCount: number;
  blockedCount: number;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface PolicyEvaluationPage {
  items: PolicyEvaluation[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  run: PolicyEvaluationRun | null;
  summary: {
    scope: "latest_run" | "returned_page";
    runId: string | null;
    evaluated: number;
    matched: number;
    insufficient: number;
    blocked: number;
    simulated: number;
    executed: 0;
  };
}
