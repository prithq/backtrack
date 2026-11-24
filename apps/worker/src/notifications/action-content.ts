import {
  NOTIFICATION_CATEGORY_TO_DB,
  NOTIFICATION_TYPES,
  type NotificationCategoryDb
} from "@backtrack/shared";

/**
 * Pure action-notification content.
 *
 * Kept free of database access so the bulk summary and single-action wording can
 * be unit tested directly.
 */

export interface NotificationContent {
  organizationId: string;
  category: NotificationCategoryDb;
  type: string;
  title: string;
  body: string;
  repositoryId: string | null;
  issueId: string | null;
  actionId: string | null;
  metadata: Record<string, unknown> | null;
}

const truncate = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;

export const actionLabelFor = (action: string): string => {
  switch (action) {
    case "ISSUE_CLOSE":
      return "Close issue";
    case "ISSUE_REOPEN":
      return "Reopen issue";
    case "ISSUE_ASSIGN":
      return "Assign issue";
    case "ISSUE_UNASSIGN":
      return "Unassign issue";
    case "ISSUE_ADD_LABEL":
      return "Add label";
    case "ISSUE_REMOVE_LABEL":
      return "Remove label";
    case "PULL_CLOSE":
      return "Close pull request";
    case "PULL_REOPEN":
      return "Reopen pull request";
    default:
      return "Maintenance action";
  }
};

const targetKind = (targetType: string): "issue" | "pull_request" =>
  targetType === "PULL_REQUEST" ? "pull_request" : "issue";

export interface ActionNotificationRow {
  id: string;
  organizationId: string;
  actorUserId: string;
  repositoryId: string;
  action: string;
  targetType: string;
  targetIssueId: string;
  targetNumber: number;
  targetTitle: string;
  targetHtmlUrl: string;
  status: "SUCCEEDED" | "FAILED";
  errorMessage: string | null;
  batchId: string | null;
  batchRequestedCount: number | null;
  batchSkippedCount: number | null;
  repository: { name: string; fullName: string };
}

export interface BatchActionRow {
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED";
  batchRequestedCount: number | null;
  batchSkippedCount: number | null;
  action: string;
}

export interface BatchSummary {
  succeeded: number;
  failed: number;
  skipped: number;
  requested: number;
  finished: boolean;
  label: string;
  title: string;
  body: string;
}

/**
 * Pure batch summary calculation. `requested - rows.length` accounts for
 * targets that were skipped before an action row existed; `batchSkippedCount`
 * also captures later queueing failures. Whichever is larger is the honest
 * skipped count.
 */
export const summarizeActionBatch = (rows: BatchActionRow[]): BatchSummary | null => {
  if (rows.length === 0) return null;

  const first = rows[0]!;
  const requested = first.batchRequestedCount ?? rows.length;
  const terminalRows = rows.filter(
    (row) => row.status === "SUCCEEDED" || row.status === "FAILED"
  );
  const finished = terminalRows.length === rows.length;
  const succeeded = terminalRows.filter((row) => row.status === "SUCCEEDED").length;
  const failed = terminalRows.filter((row) => row.status === "FAILED").length;
  const skipped = Math.max(
    first.batchSkippedCount ?? 0,
    Math.max(0, requested - rows.length)
  );
  const label = actionLabelFor(first.action);

  const counts = `${succeeded} succeeded, ${failed} failed, ${skipped} skipped`;
  const title =
    failed > 0
      ? "Bulk action finished with failures"
      : "Bulk action finished successfully";

  return {
    succeeded,
    failed,
    skipped,
    requested,
    finished,
    label,
    title,
    body: `${label}: ${counts}.`
  };
};

export const buildActionNotification = (
  row: ActionNotificationRow,
  summary: BatchSummary | null
): NotificationContent => {
  if (summary) {
    return {
      organizationId: row.organizationId,
      category: NOTIFICATION_CATEGORY_TO_DB.action_completion,
      type: NOTIFICATION_TYPES.actionBulkSummary,
      title: summary.title,
      body: `${summary.body} ${row.repository.fullName}.`,
      repositoryId: row.repositoryId,
      issueId: null,
      actionId: null,
      metadata: {
        batchId: row.batchId,
        requested: summary.requested,
        succeeded: summary.succeeded,
        failed: summary.failed,
        skipped: summary.skipped,
        actionLabel: summary.label,
        targetKind: "batch"
      }
    };
  }

  const label = actionLabelFor(row.action);
  const succeeded = row.status === "SUCCEEDED";
  const detail = succeeded
    ? `#${row.targetNumber} ${row.targetTitle} in ${row.repository.fullName}.`
    : `#${row.targetNumber} ${row.targetTitle} in ${row.repository.fullName}. ${
        row.errorMessage ? truncate(row.errorMessage, 300) : "The action did not complete."
      }`;

  return {
    organizationId: row.organizationId,
    category: NOTIFICATION_CATEGORY_TO_DB.action_completion,
    type: succeeded
      ? NOTIFICATION_TYPES.actionSucceeded
      : NOTIFICATION_TYPES.actionFailed,
    title: succeeded ? `${label} succeeded` : `${label} failed`,
    body: detail,
    repositoryId: row.repositoryId,
    issueId: row.targetIssueId,
    actionId: row.id,
    metadata: {
      targetNumber: row.targetNumber,
      targetTitle: row.targetTitle,
      targetUrl: row.targetHtmlUrl,
      targetKind: targetKind(row.targetType),
      actionLabel: label,
      outcome: succeeded ? "succeeded" : "failed"
    }
  };
};
