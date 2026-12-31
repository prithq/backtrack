import { Prisma, prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import {
  actionBatchDedupeKey,
  actionOutboxDedupeKey,
  attentionOutboxDedupeKey,
  githubOutboxDedupeKey,
  isNotificationManagerRole,
  notificationDefaultEnabled,
  NOTIFICATION_CATEGORY_TO_DB,
  NOTIFICATION_TYPES,
  recipientDedupeKey,
  type ActionCompletedEvent,
  type AttentionTransitionEvent,
  type GithubActivityEvent,
  type NotificationCategory,
  type NotificationCategoryDb,
  type NotificationEvent
} from "@backtrack/shared";

import {
  buildActionNotification,
  summarizeActionBatch,
  type ActionNotificationRow,
  type BatchSummary,
  type NotificationContent
} from "./action-content.js";

/**
 * Notification fan-out.
 *
 * Events are processed at least once. `Notification.dedupeKey` is unique and
 * inserts use `skipDuplicates`, so a retried job converges on the same rows.
 * Preference evaluation happens here, server-side, immediately before insert;
 * the UI never decides whether a notification is generated.
 *
 * A notification failure throws so BullMQ can retry this job. It never touches
 * the action or webhook delivery that produced the event.
 */

type DbClient = typeof prisma;

const categoryDb = (category: NotificationCategory): NotificationCategoryDb =>
  NOTIFICATION_CATEGORY_TO_DB[category];

const truncate = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;

// ---------------------------------------------------------------------------
// Recipient helpers
// ---------------------------------------------------------------------------

interface MemberRow {
  userId: string;
  role: string;
}

const loadMembers = async (client: DbClient, organizationId: string): Promise<MemberRow[]> =>
  client.member.findMany({
    where: { organizationId },
    select: { userId: true, role: true },
    take: 1_000
  });

const explicitPreference = async (
  client: DbClient,
  organizationId: string,
  userId: string,
  category: NotificationCategory
): Promise<boolean | null> => {
  const row = await client.notificationPreference.findUnique({
    where: {
      organizationId_userId_category: {
        organizationId,
        userId,
        category: categoryDb(category)
      }
    },
    select: { enabled: true }
  });

  return row?.enabled ?? null;
};

const preferenceEnabled = async (
  client: DbClient,
  organizationId: string,
  userId: string,
  category: NotificationCategory,
  isManager: boolean
): Promise<boolean> => {
  const explicit = await explicitPreference(client, organizationId, userId, category);
  return explicit ?? notificationDefaultEnabled(category, isManager);
};

const createForRecipients = async (
  client: DbClient,
  eventKey: string,
  recipients: string[],
  content: NotificationContent
): Promise<number> => {
  if (recipients.length === 0) return 0;

  const unique = [...new Set(recipients)];
  const result = await client.notification.createMany({
    data: unique.map((userId) => ({
      organizationId: content.organizationId,
      recipientUserId: userId,
      category: content.category,
      type: content.type,
      title: content.title,
      body: content.body,
      repositoryId: content.repositoryId,
      issueId: content.issueId,
      actionId: content.actionId,
      metadata:
        content.metadata === null
          ? Prisma.JsonNull
          : (content.metadata as Prisma.InputJsonValue),
      dedupeKey: recipientDedupeKey(eventKey, userId)
    })),
    skipDuplicates: true
  });

  return result.count;
};

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

export const processActionCompleted = async (
  client: DbClient,
  event: ActionCompletedEvent
): Promise<number> => {
  const action = await client.maintenanceAction.findUnique({
    where: { id: event.actionId, repository: { installation: { verifiedAt: { not: null } } } },
    select: {
      id: true,
      organizationId: true,
      actorUserId: true,
      repositoryId: true,
      action: true,
      targetType: true,
      targetIssueId: true,
      targetNumber: true,
      targetTitle: true,
      targetHtmlUrl: true,
      status: true,
      errorMessage: true,
      batchId: true,
      batchRequestedCount: true,
      batchSkippedCount: true,
      repository: { select: { name: true, fullName: true } }
    }
  });

  if (!action || (action.status !== "SUCCEEDED" && action.status !== "FAILED")) {
    // Intermediate state (or a deleted row): there is nothing terminal to tell
    // the user yet. A later terminal transition schedules its own event.
    return 0;
  }

  let summary: BatchSummary | null = null;

  if (action.batchId) {
    const rows = await client.maintenanceAction.findMany({
      where: { organizationId: action.organizationId, batchId: action.batchId },
      select: {
        status: true,
        batchRequestedCount: true,
        batchSkippedCount: true,
        action: true
      },
      take: 200
    });

    const calculated = summarizeActionBatch(rows);

    if (!calculated?.finished) {
      // Another target is still running. The last terminal action will produce
      // the one summary notification.
      return 0;
    }

    summary = calculated;
  }

  const content = buildActionNotification(
    action as ActionNotificationRow,
    summary
  );

  if (!content) return 0;

  const enabled = await preferenceEnabled(
    client,
    action.organizationId,
    action.actorUserId,
    "action_completion",
    false
  );

  if (!enabled) return 0;

  const eventKey = action.batchId
    ? actionBatchDedupeKey(action.batchId)
    : actionOutboxDedupeKey(action.id);

  return createForRecipients(client, eventKey, [action.actorUserId], content);
};

interface GithubSubject {
  repository: {
    id: string;
    name: string;
    fullName: string;
    organizationId: string;
    availability: string;
  };
}

const loadGithubSubject = async (
  client: DbClient,
  event: GithubActivityEvent
): Promise<GithubSubject | null> => {
  const repository = await client.repository.findFirst({
    where: { installation: { verifiedAt: { not: null } }, id: event.repositoryId, organizationId: event.organizationId },
    select: {
      id: true,
      name: true,
      fullName: true,
      organizationId: true,
      availability: true
    }
  });

  if (!repository || repository.availability !== "AVAILABLE") return null;
  return { repository };
};

export const processGithubActivity = async (
  client: DbClient,
  event: GithubActivityEvent
): Promise<number> => {
  const subject = await loadGithubSubject(client, event);
  if (!subject) return 0;

  const { repository } = subject;

  const issue = await client.issue.findFirst({
    where: {
      organizationId: event.organizationId,
      repositoryId: event.repositoryId,
      number: event.number,
      deletedAt: null
    },
    select: {
      id: true,
      number: true,
      title: true,
      htmlUrl: true,
      pullRequest: { select: { id: true } }
    }
  });

  if (!issue) return 0;

  const isPull = Boolean(issue.pullRequest);

  let title = "";
  let body = "";
  let targetUrl = issue.htmlUrl;
  let type: string = NOTIFICATION_TYPES.githubIssueOpened;

  const actor = event.actorLogin ? `@${event.actorLogin}` : "Someone";

  switch (event.activity) {
    case "issue_opened":
      title = `New issue #${issue.number}`;
      body = `${actor} opened “${truncate(issue.title, 180)}” in ${repository.fullName}.`;
      type = NOTIFICATION_TYPES.githubIssueOpened;
      break;
    case "pull_request_opened":
      title = `New pull request #${issue.number}`;
      body = `${actor} opened “${truncate(issue.title, 180)}” in ${repository.fullName}.`;
      type = NOTIFICATION_TYPES.githubPullRequestOpened;
      break;
    case "issue_comment": {
      const comment = event.githubCommentId
        ? await client.issueComment.findFirst({
            where: {
              repositoryId: event.repositoryId,
              githubCommentId: BigInt(event.githubCommentId)
            },
            select: { htmlUrl: true }
          })
        : null;
      title = `New comment on #${issue.number}`;
      body = `${actor} commented on “${truncate(issue.title, 180)}” in ${repository.fullName}.`;
      targetUrl = comment?.htmlUrl ?? issue.htmlUrl;
      type = NOTIFICATION_TYPES.githubIssueComment;
      break;
    }
    case "review_submitted": {
      const review = event.githubReviewId
        ? await client.pullRequestReview.findFirst({
            where: {
              repositoryId: event.repositoryId,
              githubReviewId: BigInt(event.githubReviewId)
            },
            select: { state: true, htmlUrl: true }
          })
        : null;
      const reviewLabel =
        review?.state === "APPROVED"
          ? "approved"
          : review?.state === "CHANGES_REQUESTED"
            ? "requested changes on"
            : "reviewed";
      title = `Review submitted on #${issue.number}`;
      body = `${actor} ${reviewLabel} “${truncate(issue.title, 180)}” in ${repository.fullName}.`;
      targetUrl = review?.htmlUrl ?? issue.htmlUrl;
      type = NOTIFICATION_TYPES.githubReviewSubmitted;
      break;
    }
    case "review_comment": {
      const comment = event.githubCommentId
        ? await client.pullRequestReviewComment.findFirst({
            where: {
              repositoryId: event.repositoryId,
              githubCommentId: BigInt(event.githubCommentId)
            },
            select: { htmlUrl: true }
          })
        : null;
      title = `New review comment on #${issue.number}`;
      body = `${actor} left a review comment on “${truncate(issue.title, 180)}” in ${repository.fullName}.`;
      targetUrl = comment?.htmlUrl ?? issue.htmlUrl;
      type = NOTIFICATION_TYPES.githubReviewComment;
      break;
    }
  }

  const members = await loadMembers(client, repository.organizationId);
  if (members.length === 0) return 0;

  const preferences = await client.notificationPreference.findMany({
    where: {
      organizationId: repository.organizationId,
      category: NOTIFICATION_CATEGORY_TO_DB.github_activity,
      userId: { in: members.map((member) => member.userId) }
    },
    select: { userId: true, enabled: true }
  });

  // GitHub activity is opt-in: only an explicit enabled row qualifies.
  const optedIn = new Set(
    preferences.filter((row) => row.enabled).map((row) => row.userId)
  );

  if (optedIn.size === 0) return 0;

  const actorUsers = event.actorGithubId
    ? new Set(
        (
          await client.account.findMany({
            where: {
              providerId: "github",
              accountId: event.actorGithubId,
              userId: { in: [...optedIn] }
            },
            select: { userId: true }
          })
        ).map((row) => row.userId)
      )
    : new Set<string>();

  const recipients = [...optedIn].filter((userId) => !actorUsers.has(userId));
  if (recipients.length === 0) return 0;

  return createForRecipients(
    client,
    githubOutboxDedupeKey(event.deliveryId, event.activity),
    recipients,
    {
      organizationId: repository.organizationId,
      category: categoryDb("github_activity"),
      type,
      title,
      body,
      repositoryId: repository.id,
      issueId: issue.id,
      actionId: null,
      metadata: {
        targetNumber: issue.number,
        targetTitle: issue.title,
        targetUrl,
        targetKind: isPull ? "pull_request" : "issue",
        actorLogin: event.actorLogin ?? null
      }
    }
  );
};

export const processAttentionTransition = async (
  client: DbClient,
  event: AttentionTransitionEvent
): Promise<number> => {
  const repository = await client.repository.findFirst({
    where: { installation: { verifiedAt: { not: null } }, id: event.repositoryId, organizationId: event.organizationId },
    select: { id: true, name: true, fullName: true, organizationId: true }
  });

  if (!repository) return 0;

  const issue = await client.issue.findFirst({
    where: {
      organizationId: event.organizationId,
      repositoryId: event.repositoryId,
      number: event.number
    },
    select: { id: true }
  });

  const members = await loadMembers(client, repository.organizationId);
  if (members.length === 0) return 0;

  const preferences = await client.notificationPreference.findMany({
    where: {
      organizationId: repository.organizationId,
      category: NOTIFICATION_CATEGORY_TO_DB.maintenance_attention,
      userId: { in: members.map((member) => member.userId) }
    },
    select: { userId: true, enabled: true }
  });

  const explicit = new Map(
    preferences.map((row) => [row.userId, row.enabled] as const)
  );

  const recipients = members
    .filter((member) => {
      const value = explicit.get(member.userId);
      return (
        value ??
        notificationDefaultEnabled(
          "maintenance_attention",
          isNotificationManagerRole(member.role)
        )
      );
    })
    .map((member) => member.userId);

  if (recipients.length === 0) return 0;

  const becameNow = event.transition === "became_now";
  const title = becameNow
    ? `Attention needed: #${event.number} ${truncate(event.title, 140)}`
    : `Attention resolved: #${event.number} ${truncate(event.title, 140)}`;
  const body = becameNow
    ? `${event.reasonMessage} · ${repository.fullName}`
    : `A high-severity attention item cleared in ${repository.fullName}.`;

  return createForRecipients(
    client,
    attentionOutboxDedupeKey(event.stateId, event.transition, event.transitionKey),
    recipients,
    {
      organizationId: repository.organizationId,
      category: categoryDb("maintenance_attention"),
      type: becameNow
        ? NOTIFICATION_TYPES.attentionNow
        : NOTIFICATION_TYPES.attentionResolved,
      title,
      body,
      repositoryId: repository.id,
      issueId: issue?.id ?? null,
      actionId: null,
      metadata: {
        targetNumber: event.number,
        targetTitle: event.title,
        targetUrl: event.htmlUrl,
        targetKind: event.subjectKind === "pull" ? "pull_request" : "issue",
        reasonCode: event.reasonCode,
        transition: event.transition
      }
    }
  );
};

/** Entry point used by the queue processor. */
export const processNotificationEvent = async (
  event: NotificationEvent
): Promise<number> => {
  switch (event.kind) {
    case "action.completed":
      return processActionCompleted(prisma, event);
    case "github.activity":
      return processGithubActivity(prisma, event);
    case "attention.transition":
      return processAttentionTransition(prisma, event);
  }
};

/** Exposed for tests that need preference semantics without a queue. */
export const evaluateNotificationPreference = async (input: {
  client?: DbClient;
  organizationId: string;
  userId: string;
  category: NotificationCategory;
  isManager?: boolean;
}): Promise<boolean> =>
  preferenceEnabled(
    input.client ?? prisma,
    input.organizationId,
    input.userId,
    input.category,
    input.isManager ?? false
  );

export const notificationLogContext = (event: NotificationEvent): Record<string, unknown> => ({
  kind: event.kind,
  ...(event.kind === "action.completed" ? { actionId: event.actionId } : {}),
  ...(event.kind === "github.activity"
    ? { deliveryId: event.deliveryId, activity: event.activity }
    : {}),
  ...(event.kind === "attention.transition"
    ? { stateId: event.stateId, transition: event.transition }
    : {})
});

export const logNotificationResult = (event: NotificationEvent, count: number): void => {
  logger.debug(
    { ...notificationLogContext(event), created: count },
    "Notification event processed"
  );
};
