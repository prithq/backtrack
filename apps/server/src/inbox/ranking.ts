import {
  ATTENTION_SEVERITY_RANK,
  type AttentionReasonCode,
  type AttentionSeverity
} from "@backtrack/shared";

import { ApiError } from "../errors.js";
import type {
  InboxItemDto,
  InboxSection,
  InboxSummaryDto,
  InboxWorkflowState
} from "./types.js";

export interface InboxCursor {
  severity: AttentionSeverity;
  ageDays: number;
  kind: "issue" | "pull";
  fullName: string;
  number: number;
  id: string;
}

export const INBOX_CURSOR_VERSION = 1;

export const sectionForSeverity = (severity: AttentionSeverity): InboxSection =>
  severity === "now" ? "needs_attention" : severity === "soon" ? "up_next" : "watch";

/**
 * Deterministic, explainable ordering. Severity is the only priority signal the
 * system owns; age then stable resource fields keep refresh-to-refresh order
 * stable without inventing a score.
 */
export const compareInboxItems = (
  a: Pick<
    InboxItemDto,
    "severity" | "ageDays" | "kind" | "repository" | "number" | "id"
  >,
  b: Pick<
    InboxItemDto,
    "severity" | "ageDays" | "kind" | "repository" | "number" | "id"
  >
): number =>
  ATTENTION_SEVERITY_RANK[a.severity] - ATTENTION_SEVERITY_RANK[b.severity] ||
  b.ageDays - a.ageDays ||
  (a.kind === b.kind ? 0 : a.kind === "issue" ? -1 : 1) ||
  a.repository.fullName.localeCompare(b.repository.fullName) ||
  a.number - b.number ||
  a.id.localeCompare(b.id);

export const REASON_ORDER: Record<AttentionReasonCode, number> = {
  security_label: 0,
  unassigned: 1,
  waiting_review: 2,
  stale_activity: 3,
  stale_draft: 4
};

export const rankReason = (
  a: { code: AttentionReasonCode; severity: AttentionSeverity; observedDays: number },
  b: { code: AttentionReasonCode; severity: AttentionSeverity; observedDays: number }
): number =>
  ATTENTION_SEVERITY_RANK[a.severity] - ATTENTION_SEVERITY_RANK[b.severity] ||
  b.observedDays - a.observedDays ||
  REASON_ORDER[a.code] - REASON_ORDER[b.code];

export const cursorFromItem = (item: InboxItemDto): InboxCursor => ({
  severity: item.severity,
  ageDays: item.ageDays,
  kind: item.kind,
  fullName: item.repository.fullName,
  number: item.number,
  id: item.id
});

export const encodeInboxCursor = (item: InboxItemDto): string =>
  Buffer.from(JSON.stringify([INBOX_CURSOR_VERSION, cursorFromItem(item)])).toString(
    "base64url"
  );

export const decodeInboxCursor = (value: string | undefined): InboxCursor | null => {
  if (!value) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8")
    ) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== 2 || parsed[0] !== INBOX_CURSOR_VERSION) {
      throw new Error("version");
    }

    const cursor = parsed[1] as InboxCursor;
    if (
      !["now", "soon", "watch"].includes(cursor.severity) ||
      !["issue", "pull"].includes(cursor.kind) ||
      !Number.isInteger(cursor.ageDays) ||
      cursor.ageDays < 0 ||
      typeof cursor.fullName !== "string" ||
      !Number.isInteger(cursor.number) ||
      typeof cursor.id !== "string"
    ) {
      throw new Error("shape");
    }

    return cursor;
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid inbox cursor");
  }
};

export const isAfterCursor = (item: InboxItemDto, cursor: InboxCursor): boolean =>
  compareInboxItems(item, {
    ...cursor,
    repository: {
      id: "",
      name: "",
      fullName: cursor.fullName,
      availability: "",
      isActive: false,
      isArchived: false,
      installationStatus: ""
    }
  }) > 0;

const severityRank = (value: string | null): number =>
  value === "now" || value === "soon" || value === "watch"
    ? ATTENTION_SEVERITY_RANK[value]
    : 99;

export interface WorkflowRow {
  issueId: string;
  state: "DEFERRED" | "DISMISSED";
  deferUntil: Date | null;
  dismissedReason: string | null;
  dismissedSeverity: string | null;
  dismissedReasonCode: string | null;
  updatedAt: Date;
}

/**
 * The active read applies a member's personal decision without mutating the
 * GitHub resource. An expired deferral becomes eligible again automatically. A
 * dismissal is reconsidered only when the deterministic reading materially
 * changes: a stronger severity or a different primary reason.
 */
export const applyWorkflow = (
  item: InboxItemDto,
  row: WorkflowRow | undefined,
  now: Date
): InboxItemDto => {
  if (!row) return item;

  if (
    row.state === "DEFERRED" &&
    row.deferUntil &&
    row.deferUntil.getTime() > now.getTime()
  ) {
    return {
      ...item,
      workflow: {
        state: "deferred",
        deferUntil: row.deferUntil.toISOString(),
        dismissedReason: null,
        updatedAt: row.updatedAt.toISOString()
      }
    };
  }

  if (row.state === "DISMISSED") {
    const reconsidered =
      severityRank(item.severity) < severityRank(row.dismissedSeverity) ||
      item.reason.code !== row.dismissedReasonCode;

    if (!reconsidered) {
      return {
        ...item,
        workflow: {
          state: "dismissed",
          deferUntil: null,
          dismissedReason: row.dismissedReason,
          updatedAt: row.updatedAt.toISOString()
        }
      };
    }
  }

  return item;
};

export const workflowMatches = (
  item: InboxItemDto,
  state: InboxWorkflowState
): boolean => item.workflow.state === state;

export const summarizeInbox = (items: InboxItemDto[]): InboxSummaryDto => {
  const active = items.filter((item) => item.workflow.state === "active");
  return {
    totalActive: active.length,
    needsAttention: active.filter((item) => item.severity === "now").length,
    upNext: active.filter((item) => item.severity === "soon").length,
    watch: active.filter((item) => item.severity === "watch").length,
    deferred: items.filter((item) => item.workflow.state === "deferred").length,
    dismissed: items.filter((item) => item.workflow.state === "dismissed").length
  };
};
