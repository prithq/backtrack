import { z } from "zod";

/**
 * Notification contracts shared by the API, the worker, and the web client.
 *
 * Wire categories are lower-case and stable. The database stores uppercase
 * enum values; the mapping lives here so no caller invents its own spelling.
 * Event payloads contain identifiers and small display snapshots only — never
 * tokens, webhook bodies, or full GitHub payloads.
 */

export const NOTIFICATION_CATEGORIES = [
  "action_completion",
  "github_activity",
  "maintenance_attention"
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CATEGORY_TO_DB = {
  action_completion: "ACTION_COMPLETION",
  github_activity: "GITHUB_ACTIVITY",
  maintenance_attention: "MAINTENANCE_ATTENTION"
} as const;

export type NotificationCategoryDb =
  (typeof NOTIFICATION_CATEGORY_TO_DB)[NotificationCategory];

export const NOTIFICATION_CATEGORY_FROM_DB: Record<
  NotificationCategoryDb,
  NotificationCategory
> = {
  ACTION_COMPLETION: "action_completion",
  GITHUB_ACTIVITY: "github_activity",
  MAINTENANCE_ATTENTION: "maintenance_attention"
};

export const NOTIFICATION_TYPES = {
  actionSucceeded: "action.succeeded",
  actionFailed: "action.failed",
  actionBulkSummary: "action.bulk.summary",
  githubIssueOpened: "github.issue_opened",
  githubPullRequestOpened: "github.pull_request_opened",
  githubIssueComment: "github.issue_comment",
  githubReviewSubmitted: "github.review_submitted",
  githubReviewComment: "github.review_comment",
  attentionNow: "attention.now",
  attentionResolved: "attention.resolved"
} as const;

export type NotificationType =
  (typeof NOTIFICATION_TYPES)[keyof typeof NOTIFICATION_TYPES];

export const NOTIFICATION_OUTBOX_EVENT_TYPE = "notification.emit";

export const NOTIFICATION_LIMITS = {
  defaultPageSize: 20,
  maxPageSize: 50,
  recentLimit: 6,
  maxUnreadBadge: 99
} as const;

/**
 * Default preference semantics.
 *
 * - Action completions go to the person who requested the action and are on by
 *   default.
 * - GitHub activity is opt-in. A workspace detects a lot of activity; notifying
 *   every member by default would be noise.
 * - Maintenance attention is on by default for owners/admins, who own the
 *   workspace-level maintenance response, and off by default for members.
 *
 * An explicit preference row always wins over these defaults.
 */
export const notificationDefaultEnabled = (
  category: NotificationCategory,
  isManager: boolean
): boolean => {
  switch (category) {
    case "action_completion":
      return true;
    case "github_activity":
      return false;
    case "maintenance_attention":
      return isManager;
  }
};

/** True when the role string contains an owner or admin token. */
export const isNotificationManagerRole = (role: string): boolean =>
  role
    .split(",")
    .map((token) => token.trim())
    .some((token) => token === "owner" || token === "admin");

// ---------------------------------------------------------------------------
// Durable notification event payloads (stored in the existing outbox table)
// ---------------------------------------------------------------------------

const idSchema = z.string().min(1).max(128);
const timestampSchema = z.string().datetime({ offset: true });

export const githubActivityKinds = [
  "issue_opened",
  "pull_request_opened",
  "issue_comment",
  "review_submitted",
  "review_comment"
] as const;

export type GithubActivityKind = (typeof githubActivityKinds)[number];

export const attentionTransitions = ["became_now", "resolved"] as const;
export type AttentionTransition = (typeof attentionTransitions)[number];

export const actionCompletedEventSchema = z.object({
  kind: z.literal("action.completed"),
  actionId: idSchema
});

export const githubActivityEventSchema = z.object({
  kind: z.literal("github.activity"),
  organizationId: idSchema,
  repositoryId: idSchema,
  deliveryId: z.string().min(1).max(200),
  activity: z.enum(githubActivityKinds),
  subjectKind: z.enum(["issue", "pull_request", "issue_comment", "review", "review_comment"]),
  number: z.number().int().positive(),
  githubCommentId: z.string().min(1).max(64).optional(),
  githubReviewId: z.string().min(1).max(64).optional(),
  actorGithubId: z.string().min(1).max(64).optional(),
  actorLogin: z.string().min(1).max(200).optional(),
  occurredAt: timestampSchema
});

export const attentionTransitionEventSchema = z.object({
  kind: z.literal("attention.transition"),
  organizationId: idSchema,
  repositoryId: idSchema,
  stateId: idSchema,
  subjectKind: z.enum(["issue", "pull"]),
  transition: z.enum(attentionTransitions),
  /** Stable identity for this exact transition (a millisecond timestamp). */
  transitionKey: z.string().min(1).max(64),
  severity: z.enum(["now", "soon", "watch"]),
  reasonCode: z.string().min(1).max(64),
  reasonMessage: z.string().min(1).max(500),
  number: z.number().int().positive(),
  title: z.string().min(1).max(500),
  htmlUrl: z.string().url().max(2_000),
  repositoryName: z.string().min(1).max(200),
  repositoryFullName: z.string().min(1).max(400)
});

export const notificationEventSchema = z.discriminatedUnion("kind", [
  actionCompletedEventSchema,
  githubActivityEventSchema,
  attentionTransitionEventSchema
]);

export type NotificationEvent = z.infer<typeof notificationEventSchema>;
export type ActionCompletedEvent = z.infer<typeof actionCompletedEventSchema>;
export type GithubActivityEvent = z.infer<typeof githubActivityEventSchema>;
export type AttentionTransitionEvent = z.infer<
  typeof attentionTransitionEventSchema
>;

// ---------------------------------------------------------------------------
// Deduplication keys
//
// Outbox keys make event scheduling idempotent. Recipient keys make notification
// persistence idempotent even if a queue job is retried or re-delivered.
// ---------------------------------------------------------------------------

export const actionOutboxDedupeKey = (actionId: string): string =>
  `notification:action:${actionId}`;

export const actionBatchDedupeKey = (batchId: string): string =>
  `notification:action-batch:${batchId}`;

export const githubOutboxDedupeKey = (
  deliveryId: string,
  activity: GithubActivityKind
): string => `notification:github:${deliveryId}:${activity}`;

export const attentionOutboxDedupeKey = (
  stateId: string,
  transition: AttentionTransition,
  transitionKey: string
): string => `notification:attention:${stateId}:${transition}:${transitionKey}`;

export const recipientDedupeKey = (
  eventKey: string,
  userId: string
): string => `${eventKey}:user:${userId}`;
