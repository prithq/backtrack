import type { GithubActivityEvent } from "@backtrack/shared";

/**
 * Extracts a notification event from an already-supported GitHub delivery.
 *
 * Only the five activity kinds below are emitted. The full webhook payload is
 * never stored in the notification event: the worker re-reads the persisted
 * local row for title/url/context. The event carries the GitHub ids needed for
 * that lookup and a stable dedupe identity.
 */

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const asString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

const nested = (
  payload: Record<string, unknown>,
  key: string
): Record<string, unknown> | null => asRecord(payload[key]);

const sender = (payload: Record<string, unknown>): {
  actorGithubId?: string;
  actorLogin?: string;
} => {
  const actor = asRecord(payload.sender);
  const id = actor ? asNumber(actor.id) : null;
  const login = actor ? asString(actor.login) : null;

  return {
    ...(id !== null ? { actorGithubId: String(id) } : {}),
    ...(login ? { actorLogin: login } : {})
  };
};

const occurredAt = (value: unknown, fallback: string): string => {
  const raw = asString(value);
  if (!raw) return fallback;
  const date = new Date(raw);
  return Number.isFinite(date.getTime()) ? date.toISOString() : fallback;
};

export interface GithubActivityDelivery {
  eventName: string;
  action: string | null;
  payload: unknown;
  deliveryId: string;
  organizationId: string;
  repositoryId: string;
  now?: Date;
}

export const buildGithubActivityEvent = (
  delivery: GithubActivityDelivery
): GithubActivityEvent | null => {
  const payload = asRecord(delivery.payload);
  if (!payload) return null;

  const nowIso = (delivery.now ?? new Date()).toISOString();
  const actor = sender(payload);

  if (delivery.eventName === "issues" && delivery.action === "opened") {
    const issue = nested(payload, "issue");
    if (!issue || asRecord(issue.pull_request)) return null;
    const number = asNumber(issue.number);
    if (number === null) return null;

    return {
      kind: "github.activity",
      organizationId: delivery.organizationId,
      repositoryId: delivery.repositoryId,
      deliveryId: delivery.deliveryId,
      activity: "issue_opened",
      subjectKind: "issue",
      number,
      ...actor,
      occurredAt: occurredAt(issue.created_at, nowIso)
    };
  }

  if (delivery.eventName === "pull_request" && delivery.action === "opened") {
    const pull = nested(payload, "pull_request");
    const number = pull ? asNumber(pull.number) : null;
    if (!pull || number === null) return null;

    return {
      kind: "github.activity",
      organizationId: delivery.organizationId,
      repositoryId: delivery.repositoryId,
      deliveryId: delivery.deliveryId,
      activity: "pull_request_opened",
      subjectKind: "pull_request",
      number,
      ...actor,
      occurredAt: occurredAt(pull.created_at, nowIso)
    };
  }

  if (delivery.eventName === "issue_comment" && delivery.action === "created") {
    const issue = nested(payload, "issue");
    const comment = nested(payload, "comment");
    const number = issue ? asNumber(issue.number) : null;
    const commentId = comment ? asNumber(comment.id) : null;

    if (number === null || commentId === null) return null;

    return {
      kind: "github.activity",
      organizationId: delivery.organizationId,
      repositoryId: delivery.repositoryId,
      deliveryId: delivery.deliveryId,
      activity: "issue_comment",
      subjectKind: "issue_comment",
      number,
      githubCommentId: String(commentId),
      ...actor,
      occurredAt: occurredAt(comment?.created_at, nowIso)
    };
  }

  if (delivery.eventName === "pull_request_review" && delivery.action === "submitted") {
    const pull = nested(payload, "pull_request");
    const review = nested(payload, "review");
    const number = pull ? asNumber(pull.number) : null;
    const reviewId = review ? asNumber(review.id) : null;

    if (number === null || reviewId === null) return null;

    return {
      kind: "github.activity",
      organizationId: delivery.organizationId,
      repositoryId: delivery.repositoryId,
      deliveryId: delivery.deliveryId,
      activity: "review_submitted",
      subjectKind: "review",
      number,
      githubReviewId: String(reviewId),
      ...actor,
      occurredAt: occurredAt(review?.submitted_at, nowIso)
    };
  }

  if (
    delivery.eventName === "pull_request_review_comment" &&
    delivery.action === "created"
  ) {
    const pull = nested(payload, "pull_request");
    const comment = nested(payload, "comment");
    const number = pull ? asNumber(pull.number) : null;
    const commentId = comment ? asNumber(comment.id) : null;

    if (number === null || commentId === null) return null;

    return {
      kind: "github.activity",
      organizationId: delivery.organizationId,
      repositoryId: delivery.repositoryId,
      deliveryId: delivery.deliveryId,
      activity: "review_comment",
      subjectKind: "review_comment",
      number,
      githubCommentId: String(commentId),
      ...actor,
      occurredAt: occurredAt(comment?.created_at, nowIso)
    };
  }

  return null;
};
