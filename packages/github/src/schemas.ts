import { z } from "zod";

/**
 * Schemas for the GitHub payload shapes we actually consume.
 *
 * These are intentionally narrow: we validate the envelope and the fields we
 * persist, not the entire GitHub object graph. Unknown extra fields are ignored
 * so a GitHub API addition cannot break ingestion.
 *
 * `passthrough()` is used at the edges because GitHub evolves its payloads; the
 * typed output still only exposes the validated fields.
 */

const isoDate = z.string().min(1);
const nullableIsoDate = isoDate.nullable();

/** A GitHub user/bot/organization reference. */
export const githubUserSchema = z
  .object({
    id: z.number().int().positive(),
    login: z.string().min(1),
    node_id: z.string().optional(),
    avatar_url: z.string().optional(),
    html_url: z.string().optional(),
    type: z.string().optional()
  })
  .passthrough();

export type GitHubUser = z.infer<typeof githubUserSchema>;

export const githubLabelSchema = z
  .object({
    id: z.number().int().positive().optional(),
    node_id: z.string().optional(),
    name: z.string().min(1),
    description: z.string().nullable().optional(),
    color: z.string().min(1)
  })
  .passthrough();

export const githubMilestoneSchema = z
  .object({
    id: z.number().int().positive(),
    number: z.number().int(),
    title: z.string(),
    description: z.string().nullable().optional(),
    state: z.string(),
    due_on: nullableIsoDate.optional(),
    created_at: isoDate,
    updated_at: isoDate,
    closed_at: nullableIsoDate.optional()
  })
  .passthrough();

export const githubRepoRefSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().min(1),
    full_name: z.string().min(1),
    owner: z.object({ login: z.string().min(1) }).passthrough(),
    default_branch: z.string().nullable().optional(),
    private: z.boolean().optional(),
    archived: z.boolean().optional(),
    html_url: z.string().optional()
  })
  .passthrough();

export const githubInstallationRefSchema = z
  .object({
    id: z.number().int().positive(),
    account: githubUserSchema.nullable().optional(),
    target_type: z.string().optional()
  })
  .passthrough();

/**
 * Issue payload. GitHub returns the same shape for PR-backed issues, where
 * `pull_request` is present; the sync layer uses that to avoid double storage.
 */
export const githubIssueSchema = z
  .object({
    id: z.number().int().positive(),
    number: z.number().int().positive(),
    title: z.string(),
    body: z.string().nullable().optional(),
    state: z.enum(["open", "closed"]),
    state_reason: z.string().nullable().optional(),
    locked: z.boolean().optional(),
    user: githubUserSchema.nullable().optional(),
    labels: z.array(githubLabelSchema).optional(),
    assignees: z.array(githubUserSchema).nullable().optional(),
    assignee: githubUserSchema.nullable().optional(),
    milestone: githubMilestoneSchema.nullable().optional(),
    comments: z.number().int().nonnegative().optional(),
    html_url: z.string(),
    created_at: isoDate,
    updated_at: isoDate,
    closed_at: nullableIsoDate.optional(),
    pull_request: z
      .object({
        url: z.string().optional(),
        html_url: z.string().optional(),
        merged_at: nullableIsoDate.optional()
      })
      .passthrough()
      .optional()
  })
  .passthrough();

export type GitHubIssue = z.infer<typeof githubIssueSchema>;

export const githubPullRequestSchema = z
  .object({
    id: z.number().int().positive(),
    number: z.number().int().positive(),
    title: z.string(),
    body: z.string().nullable().optional(),
    state: z.enum(["open", "closed"]),
    locked: z.boolean().optional(),
    user: githubUserSchema.nullable().optional(),
    labels: z.array(githubLabelSchema).optional(),
    assignees: z.array(githubUserSchema).nullable().optional(),
    milestone: githubMilestoneSchema.nullable().optional(),
    comments: z.number().int().nonnegative().optional(),
    html_url: z.string(),
    created_at: isoDate,
    updated_at: isoDate,
    closed_at: nullableIsoDate.optional(),
    merged_at: nullableIsoDate.optional(),
    merge_commit_sha: z.string().nullable().optional(),
    draft: z.boolean().optional(),
    merged: z.boolean().optional(),
    additions: z.number().int().nonnegative().optional(),
    deletions: z.number().int().nonnegative().optional(),
    changed_files: z.number().int().nonnegative().optional(),
    commits: z.number().int().nonnegative().optional(),
    review_comments: z.number().int().nonnegative().optional(),
    requested_reviewers: z.array(githubUserSchema).nullable().optional(),
    base: z.object({ ref: z.string() }).passthrough(),
    head: z.object({ ref: z.string() }).passthrough()
  })
  .passthrough();

export type GitHubPullRequest = z.infer<typeof githubPullRequestSchema>;

export const githubIssueCommentSchema = z
  .object({
    id: z.number().int().positive(),
    body: z.string().nullable().optional(),
    user: githubUserSchema.nullable().optional(),
    html_url: z.string(),
    created_at: isoDate,
    updated_at: isoDate,
    issue_url: z.string().optional()
  })
  .passthrough();

export type GitHubIssueComment = z.infer<typeof githubIssueCommentSchema>;

export const githubReviewSchema = z
  .object({
    id: z.number().int().positive(),
    user: githubUserSchema.nullable().optional(),
    state: z.string(),
    body: z.string().nullable().optional(),
    commit_id: z.string().nullable().optional(),
    html_url: z.string().optional(),
    submitted_at: nullableIsoDate.optional()
  })
  .passthrough();

export type GitHubReview = z.infer<typeof githubReviewSchema>;

export const githubReviewCommentSchema = z
  .object({
    id: z.number().int().positive(),
    body: z.string().nullable().optional(),
    user: githubUserSchema.nullable().optional(),
    path: z.string().optional(),
    line: z.number().int().nullable().optional(),
    original_line: z.number().int().nullable().optional(),
    side: z.string().nullable().optional(),
    commit_id: z.string().nullable().optional(),
    in_reply_to_id: z.number().int().nullable().optional(),
    pull_request_review_id: z.number().int().nullable().optional(),
    html_url: z.string(),
    created_at: isoDate,
    updated_at: isoDate
  })
  .passthrough();

export type GitHubReviewComment = z.infer<typeof githubReviewCommentSchema>;

export const githubCommitSchema = z
  .object({
    sha: z.string().min(7),
    html_url: z.string(),
    commit: z
      .object({
        message: z.string(),
        author: z
          .object({
            name: z.string().optional(),
            date: nullableIsoDate.optional()
          })
          .nullable()
          .optional(),
        committer: z
          .object({
            name: z.string().optional(),
            date: nullableIsoDate.optional()
          })
          .nullable()
          .optional()
      })
      .passthrough(),
    author: githubUserSchema.nullable().optional(),
    committer: githubUserSchema.nullable().optional()
  })
  .passthrough();

export type GitHubCommit = z.infer<typeof githubCommitSchema>;

/**
 * Push-payload commit shape. This is the git commit object, which is NOT the
 * REST commit object: identity is `id` rather than `sha`, the URL is `url`, and
 * `author`/`committer` carry only a git name/email/username with no numeric
 * GitHub id. Reconciliation later enriches these rows through the REST API.
 */
export const githubPushCommitSchema = z
  .object({
    id: z.string().min(7),
    message: z.string(),
    timestamp: nullableIsoDate.optional(),
    url: z.string().optional(),
    author: z
      .object({
        name: z.string().optional(),
        email: z.string().optional(),
        username: z.string().nullable().optional()
      })
      .passthrough()
      .nullable()
      .optional(),
    committer: z
      .object({
        name: z.string().optional(),
        email: z.string().optional(),
        username: z.string().nullable().optional()
      })
      .passthrough()
      .nullable()
      .optional()
  })
  .passthrough();

export type GitHubPushCommit = z.infer<typeof githubPushCommitSchema>;

/**
 * Webhook envelope. Only headers we trust are extracted before this point; the
 * body is validated per event family.
 *
 * Deliberately lenient: it only requires numeric ids. Events we do not process
 * are still recorded (as ignored), and they must not be rejected merely because
 * their resource shape differs. Each processor validates its own nested
 * resource strictly.
 */
export const webhookEnvelopeSchema = z
  .object({
    action: z.string().optional(),
    installation: z.object({ id: z.number().int().positive() }).passthrough().optional(),
    repository: z.object({ id: z.number().int().positive() }).passthrough().optional(),
    sender: githubUserSchema.optional()
  })
  .passthrough();

export type WebhookEnvelope = z.infer<typeof webhookEnvelopeSchema>;

/** Events this system implements. Anything else is recorded as ignored. */
export const SUPPORTED_WEBHOOK_EVENTS = [
  "installation",
  "installation_repositories",
  "issues",
  "issue_comment",
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "label",
  "milestone",
  "push"
] as const;

export type SupportedWebhookEvent = (typeof SUPPORTED_WEBHOOK_EVENTS)[number];

export const supportedWebhookEventSchema = z.enum(SUPPORTED_WEBHOOK_EVENTS);

export const isSupportedWebhookEvent = (
  eventName: string
): eventName is SupportedWebhookEvent =>
  (SUPPORTED_WEBHOOK_EVENTS as readonly string[]).includes(eventName);

/**
 * Actions we apply, per event family. Actions outside these lists are persisted
 * as ignored rather than treated as errors: GitHub adds actions over time and
 * an unknown one must never fail a delivery.
 */
export const SUPPORTED_ACTIONS: Record<SupportedWebhookEvent, readonly string[]> =
  {
    installation: [
      "created",
      "deleted",
      "suspend",
      "unsuspend",
      "new_permissions_accepted"
    ],
    installation_repositories: ["added", "removed"],
    issues: [
      "opened",
      "edited",
      "closed",
      "reopened",
      "assigned",
      "unassigned",
      "labeled",
      "unlabeled",
      "milestoned",
      "demilestoned",
      "deleted"
    ],
    issue_comment: ["created", "edited", "deleted"],
    pull_request: [
      "opened",
      "edited",
      "closed",
      "reopened",
      "synchronize",
      "ready_for_review",
      "converted_to_draft",
      "review_requested",
      "review_request_removed",
      "assigned",
      "unassigned",
      "labeled",
      "unlabeled"
    ],
    pull_request_review: ["submitted", "dismissed", "edited"],
    pull_request_review_comment: ["created", "edited", "deleted"],
    label: ["created", "edited", "deleted"],
    milestone: ["created", "edited", "closed", "opened", "deleted"],
    push: ["push"]
  };

export const isSupportedAction = (
  eventName: SupportedWebhookEvent,
  action: string | null
): boolean => {
  // `push` has no action field.
  if (eventName === "push") {
    return true;
  }

  if (action === null) {
    return false;
  }

  return SUPPORTED_ACTIONS[eventName].includes(action);
};
