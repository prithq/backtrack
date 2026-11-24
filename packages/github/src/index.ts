export {
  getClient,
  githubConcurrency,
  GitHubRequestFailure,
  isNotFoundFailure,
  mapWithConcurrency,
  RateLimiter,
  withGitHubRetry,
  type GitHubClientDeps,
  type GitHubRequestOptions,
  type InstallationOctokit,
  type RateLimitState
} from "./client.js";

export {
  computeRetryDelayMs,
  isRetryable,
  sanitizeGitHubError,
  type SanitizedGitHubError
} from "./errors.js";

export {
  isBotUser,
  normalizeActor,
  normalizeActorOrNull,
  normalizeCommit,
  normalizeIssue,
  normalizeIssueComment,
  normalizeIssueState,
  normalizeLabel,
  normalizeMilestone,
  normalizePullRequest,
  normalizePullRequestState,
  normalizeReview,
  normalizeReviewComment,
  normalizePushCommit,
  normalizeReviewState,
  normalizeStateReason,
  type NormalizedActor,
  type NormalizedCommit,
  type NormalizedIssue,
  type NormalizedIssueComment,
  type NormalizedLabel,
  type NormalizedMilestone,
  type NormalizedPullRequest,
  type NormalizedPushCommit,
  type NormalizedReview,
  type NormalizedReviewComment
} from "./normalize.js";

export {
  defaultDb,
  isStaleUpdate,
  recordContributorActivity,
  resolveInstallationByGithubId,
  resolveRepository,
  upsertActor,
  upsertActorOrNull,
  type ContributorActivity,
  type DbClient,
  type ResolvedRepository
} from "./resolve.js";

export {
  tombstoneIssue,
  tombstoneLabel,
  tombstoneMilestone,
  upsertIssue,
  upsertLabel,
  upsertPullRequest,
  type UpsertContext,
  type UpsertIssueInput,
  type UpsertPullRequestInput
} from "./persist-issues.js";

export {
  tombstoneIssueComment,
  tombstoneReviewComment,
  upsertIssueComment,
  upsertPullRequestReview,
  upsertReviewComment
} from "./persist-comments.js";

export {
  touchContributor,
  upsertCommit,
  upsertPushCommit,
  type UpsertPushCommitInput
} from "./persist-commits.js";

export {
  SUPPORTED_ACTIONS,
  SUPPORTED_WEBHOOK_EVENTS,
  githubCommitSchema,
  githubInstallationRefSchema,
  githubIssueCommentSchema,
  githubIssueSchema,
  githubLabelSchema,
  githubMilestoneSchema,
  githubPullRequestSchema,
  githubPushCommitSchema,
  githubRepoRefSchema,
  githubReviewCommentSchema,
  githubReviewSchema,
  githubUserSchema,
  isSupportedAction,
  isSupportedWebhookEvent,
  supportedWebhookEventSchema,
  webhookEnvelopeSchema,
  type GitHubCommit,
  type GitHubIssue,
  type GitHubIssueComment,
  type GitHubPullRequest,
  type GitHubPushCommit,
  type GitHubReview,
  type GitHubReviewComment,
  type GitHubUser,
  type SupportedWebhookEvent,
  type WebhookEnvelope
} from "./schemas.js";

export {
  getInstallationOctokitForApp,
  getWebhookSecret,
  githubApp,
  isGitHubAppConfigured,
  normalizePrivateKey,
  readGitHubAppCredentials,
  type GitHubAppCredentials
} from "./app.js";

export {
  computeWebhookSignature,
  isWellFormedSignature,
  parseWebhookHeaders,
  verifyWebhookSignature,
  type HeaderParseResult,
  type SignatureVerificationResult,
  type WebhookHeaders,
  type WebhookSignatureInput
} from "./webhook-signature.js";

export {
  actionRequestOutboxPayloadSchema,
  claimDueOutboxEvents,
  failOutboxEvent,
  markOutboxPublished,
  OUTBOX_EVENT_TYPES,
  OUTBOX_MAX_ATTEMPTS_DEFAULT,
  PermanentOutboxError,
  recordDelivery,
  reconciliationRequestOutboxPayloadSchema,
  releaseOutboxForRetry,
  syncRequestOutboxPayloadSchema,
  type ActionRequestOutboxPayload,
  type ClaimedOutboxEvent,
  type ClaimOptions,
  type OutboxReleaseOutcome,
  type ReconciliationRequestOutboxPayload,
  type RecordDeliveryInput,
  type RecordDeliveryResult,
  type SyncRequestOutboxPayload
} from "./outbox.js";

export {
  applyWebhookDelivery,
  IgnorableDelivery,
  PermanentProcessingError,
  type ApplyOutcome,
  type DeliveryContext
} from "./webhook-processors.js";

export {
  applyInstallationEvent,
  applyInstallationRepositoriesEvent,
  restoreInstallationRepositories,
  upsertRepositoryFromGitHub,
  type InstallationEventInput,
  type InstallationEventOutcome,
  type UpsertRepositoryInput
} from "./persist-installations.js";

export {
  calculateRepositoryMetrics,
  persistMetricSnapshot,
  toUtcDate,
  windowToStart,
  type CalculateMetricsInput,
  type MetricValues,
  type MetricsConfig,
  type PersistSnapshotInput
} from "./metrics.js";

export {
  RepositorySyncInactiveError,
  runRepositorySync,
  type RepositorySyncRunnerOptions,
  type SyncDeps,
  type SyncPhaseResult,
  type SyncProgress,
  type SyncRepositoryRef
} from "./sync.js";

export {
  ACTION_CODES,
  actionIsSupported,
  actionsForPermissions,
  actionTargetType,
  executeGitHubAction,
  REQUIRED_PERMISSION,
  REQUIRED_PERMISSION_LEVEL,
  reversalFor,
  type ActionCapability,
  type ActionCode,
  type ActionExecutionInput,
  type ActionExecutionResult,
  type ActionTargetType,
  type InstallationPermissions
} from "./actions.js";
