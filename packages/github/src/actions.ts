import type { InstallationOctokit } from "./client.js";

/**
 * Supported write actions.
 *
 * Only actions covered by the `issues: write` permission are implemented.
 * Approving or requesting changes is deliberately excluded: it needs
 * `pull_requests: write` and creates review events that cannot be reliably
 * undone. Pull-request close/reopen is supported because GitHub exposes it
 * through the issue conversation endpoint.
 */
export const ACTION_CODES = [
  "issue.close",
  "issue.reopen",
  "issue.assign",
  "issue.unassign",
  "issue.add_label",
  "issue.remove_label",
  "pull.close",
  "pull.reopen"
] as const;

export type ActionCode = (typeof ACTION_CODES)[number];

export type ActionTargetType = "issue" | "pull_request";

export interface ActionExecutionInput {
  owner: string;
  repo: string;
  issueNumber: number;
  action: ActionCode;
  login?: string;
  label?: string;
}

export interface ActionExecutionResult {
  action: ActionCode;
  /** True when GitHub was already in the requested state. */
  noop: boolean;
  state?: "open" | "closed";
  login?: string;
  label?: string;
}

export type InstallationPermissions = Record<string, string>;

export const REQUIRED_PERMISSION = "issues";
export const REQUIRED_PERMISSION_LEVEL = "write";

export const actionTargetType = (action: ActionCode): ActionTargetType =>
  action.startsWith("pull.") ? "pull_request" : "issue";

export const actionIsSupported = (action: string): action is ActionCode =>
  (ACTION_CODES as readonly string[]).includes(action);

/** The safe inverse action, or null when there is no reliable reversal. */
export const reversalFor = (action: ActionCode): ActionCode | null => {
  switch (action) {
    case "issue.close":
      return "issue.reopen";
    case "issue.reopen":
      return "issue.close";
    case "pull.close":
      return "pull.reopen";
    case "pull.reopen":
      return "pull.close";
    case "issue.assign":
      return "issue.unassign";
    case "issue.unassign":
      return "issue.assign";
    case "issue.add_label":
      return "issue.remove_label";
    case "issue.remove_label":
      return "issue.add_label";
    default:
      return null;
  }
};

export interface ActionCapability {
  action: ActionCode;
  available: boolean;
  reason: string | null;
}

export const actionsForPermissions = (
  permissions: InstallationPermissions | null
): ActionCapability[] => {
  const hasWrite = permissions?.[REQUIRED_PERMISSION] === "write";

  return ACTION_CODES.map((action) => ({
    action,
    available: hasWrite,
    reason: hasWrite
      ? null
      : `The GitHub App needs ${REQUIRED_PERMISSION}: ${REQUIRED_PERMISSION_LEVEL} to perform this action.`
  }));
};

const isNotFound = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "status" in error &&
  (error as { status?: unknown }).status === 404;

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

/**
 * Executes one action through an installation-scoped Octokit client.
 *
 * The function is idempotent for state changes: closing an already-closed
 * conversation is a successful no-op, as is assigning someone who is already
 * assigned or adding an existing label. Removing a label that is not attached
 * is also a no-op. Callers still record the attempt in the audit ledger.
 */
export const executeGitHubAction = async (
  octokit: InstallationOctokit,
  input: ActionExecutionInput
): Promise<ActionExecutionResult> => {
  const { owner, repo, issueNumber, action } = input;

  if (action === "issue.assign" || action === "issue.unassign") {
    if (!input.login) {
      throw new Error("assign/unassign requires a login");
    }

    if (action === "issue.assign") {
      await octokit.rest.issues.addAssignees({
        owner,
        repo,
        issue_number: issueNumber,
        assignees: [input.login]
      });
    } else {
      await octokit.rest.issues.removeAssignees({
        owner,
        repo,
        issue_number: issueNumber,
        assignees: [input.login]
      });
    }

    return { action, noop: false, login: input.login };
  }

  if (action === "issue.add_label" || action === "issue.remove_label") {
    if (!input.label) {
      throw new Error("label actions require a label name");
    }

    if (action === "issue.add_label") {
      await octokit.rest.issues.addLabels({
        owner,
        repo,
        issue_number: issueNumber,
        labels: [input.label]
      });
      return { action, noop: false, label: input.label };
    }

    // Confirm the conversation exists before treating a missing label as a
    // harmless no-op. Otherwise a deleted issue would look like success.
    await octokit.rest.issues.get({ owner, repo, issue_number: issueNumber });

    try {
      await octokit.rest.issues.removeLabel({
        owner,
        repo,
        issue_number: issueNumber,
        name: input.label
      });
      return { action, noop: false, label: input.label };
    } catch (error) {
      // GitHub returns 404 when the label is not attached. Treating that as a
      // successful no-op keeps retries safe; the issue itself was already
      // resolved and verified by the caller.
      if (isNotFound(error)) {
        return { action, noop: true, label: input.label };
      }
      throw error;
    }
  }

  const desiredState: "open" | "closed" = action.endsWith(".close")
    ? "closed"
    : "open";

  const current = await octokit.rest.issues.get({
    owner,
    repo,
    issue_number: issueNumber
  });

  const currentState = current.data.state === "closed" ? "closed" : "open";
  const isPull = Boolean(record(current.data)?.pull_request);

  if (action.startsWith("pull.") && !isPull) {
    throw new Error("The target is not a pull request");
  }

  if (action.startsWith("issue.") && isPull) {
    throw new Error("The target is a pull request, not an issue");
  }

  if (currentState === desiredState) {
    return { action, noop: true, state: desiredState };
  }

  await octokit.rest.issues.update({
    owner,
    repo,
    issue_number: issueNumber,
    state: desiredState
  });

  return { action, noop: false, state: desiredState };
};
