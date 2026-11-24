import type {
  GitHubActionStatus,
  GitHubActionTargetType,
  GitHubActionType
} from "@backtrack/database";
import {
  type ActionCode,
  type ActionTargetType
} from "@backtrack/github";

/**
 * Action policy.
 *
 * Pure mappings and state guards live here so the API, worker, and tests agree
 * on what an action means and when it is valid.
 */

export const ACTION_TO_DB: Record<ActionCode, GitHubActionType> = {
  "issue.close": "ISSUE_CLOSE",
  "issue.reopen": "ISSUE_REOPEN",
  "issue.assign": "ISSUE_ASSIGN",
  "issue.unassign": "ISSUE_UNASSIGN",
  "issue.add_label": "ISSUE_ADD_LABEL",
  "issue.remove_label": "ISSUE_REMOVE_LABEL",
  "pull.close": "PULL_CLOSE",
  "pull.reopen": "PULL_REOPEN"
};

export const DB_TO_ACTION: Record<GitHubActionType, ActionCode> = {
  ISSUE_CLOSE: "issue.close",
  ISSUE_REOPEN: "issue.reopen",
  ISSUE_ASSIGN: "issue.assign",
  ISSUE_UNASSIGN: "issue.unassign",
  ISSUE_ADD_LABEL: "issue.add_label",
  ISSUE_REMOVE_LABEL: "issue.remove_label",
  PULL_CLOSE: "pull.close",
  PULL_REOPEN: "pull.reopen"
};

export const TARGET_TO_DB: Record<ActionTargetType, GitHubActionTargetType> = {
  issue: "ISSUE",
  pull_request: "PULL_REQUEST"
};

export const DB_TO_TARGET: Record<GitHubActionTargetType, ActionTargetType> = {
  ISSUE: "issue",
  PULL_REQUEST: "pull_request"
};

export const ACTION_LABELS: Record<ActionCode, string> = {
  "issue.close": "Close issue",
  "issue.reopen": "Reopen issue",
  "issue.assign": "Assign contributor",
  "issue.unassign": "Unassign contributor",
  "issue.add_label": "Add label",
  "issue.remove_label": "Remove label",
  "pull.close": "Close pull request",
  "pull.reopen": "Reopen pull request"
};

/** Pull state as stored locally. */
export type LocalTargetState = "open" | "closed" | "merged";

export interface ActionRequestPayload {
  action: ActionCode;
  targetType: ActionTargetType;
  number: number;
  login?: string;
  label?: string;
  expectedState?: LocalTargetState;
  expectedUpdatedAt?: string;
}

export interface ActionValidationInput extends ActionRequestPayload {
  currentState: LocalTargetState;
  currentUpdatedAt: string;
  isPullRequest: boolean;
}

export type ValidationFailure =
  | "TARGET_TYPE_MISMATCH"
  | "INVALID_STATE"
  | "STALE_STATE"
  | "MISSING_PAYLOAD";

/**
 * Confirms the action is meaningful for the current local state. It does not
 * call GitHub; external state is re-checked by the worker before execution.
 */
export const validateAction = (
  input: ActionValidationInput
): ValidationFailure | null => {
  if (input.targetType === "pull_request" && !input.isPullRequest) {
    return "TARGET_TYPE_MISMATCH";
  }
  if (input.targetType === "issue" && input.isPullRequest) {
    return "TARGET_TYPE_MISMATCH";
  }

  if (
    (input.action === "issue.assign" ||
      input.action === "issue.unassign" ||
      input.action === "issue.add_label" ||
      input.action === "issue.remove_label") &&
    input.targetType !== "issue"
  ) {
    return "TARGET_TYPE_MISMATCH";
  }

  if (
    (input.action === "issue.assign" || input.action === "issue.unassign") &&
    !input.login
  ) {
    return "MISSING_PAYLOAD";
  }

  if (
    (input.action === "issue.add_label" ||
      input.action === "issue.remove_label") &&
    !input.label
  ) {
    return "MISSING_PAYLOAD";
  }

  if (input.expectedUpdatedAt && input.expectedUpdatedAt !== input.currentUpdatedAt) {
    return "STALE_STATE";
  }

  if (input.expectedState && input.expectedState !== input.currentState) {
    return "STALE_STATE";
  }

  if (input.action.endsWith(".close")) {
    if (input.currentState !== "open") return "INVALID_STATE";
  }

  if (input.action.endsWith(".reopen")) {
    if (input.currentState !== "closed") return "INVALID_STATE";
  }

  return null;
};

export const expectedStateFor = (action: ActionCode): "open" | "closed" => {
  if (action.endsWith(".close")) return "closed";
  if (action.endsWith(".reopen")) return "open";
  return "open";
};

/** Human-readable result shown in the confirmation dialog before execution. */
export const describeExpectedResult = (
  action: ActionCode,
  input: { login?: string; label?: string }
): string => {
  switch (action) {
    case "issue.close":
      return "Issue moves from open to closed on GitHub.";
    case "issue.reopen":
      return "Issue moves from closed to open on GitHub.";
    case "pull.close":
      return "Pull request moves from open to closed on GitHub. It is not merged.";
    case "pull.reopen":
      return "Closed pull request moves back to open on GitHub.";
    case "issue.assign":
      return `${input.login ?? "The contributor"} is assigned to the issue.`;
    case "issue.unassign":
      return `${input.login ?? "The contributor"} is removed from the assignees.`;
    case "issue.add_label":
      return `The label "${input.label ?? ""}" is added to the issue.`;
    case "issue.remove_label":
      return `The label "${input.label ?? ""}" is removed from the issue.`;
  }
};

export type ActionStatusDto = "pending" | "running" | "succeeded" | "failed";

export const STATUS_TO_DTO: Record<GitHubActionStatus, ActionStatusDto> = {
  PENDING: "pending",
  RUNNING: "running",
  SUCCEEDED: "succeeded",
  FAILED: "failed"
};

export interface ActionCapabilityDto {
  action: ActionCode;
  label: string;
  available: boolean;
  reason: string | null;
  reversible: boolean;
}

export interface ActionDto {
  id: string;
  status: ActionStatusDto;
  action: ActionCode;
  label: string;
  targetType: ActionTargetType;
  repository: { id: string; name: string; fullName: string };
  target: {
    issueId: string;
    number: number;
    title: string;
    htmlUrl: string;
    stateAtRequest: LocalTargetState;
  };
  actor: { id: string; name: string | null };
  request: { login?: string; label?: string };
  expectedState: string | null;
  expectedUpdatedAt: string | null;
  result: { state?: "open" | "closed"; login?: string; label?: string; noop?: boolean } | null;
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

export interface ActionCapabilitiesDto {
  repository: { id: string; name: string; fullName: string };
  installation: {
    status: string;
    permissionsKnown: boolean;
    permissionsStale: boolean;
    permissionsUpdatedAt: string | null;
    permissions: Record<string, string>;
  };
  requiredPermission: string;
  actions: ActionCapabilityDto[];
}
