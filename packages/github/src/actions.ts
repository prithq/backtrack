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

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

const hasLogin = (value: unknown, login: string): boolean => {
  const entries = Array.isArray(value) ? value : [];
  return entries.some((entry) => {
    const item = record(entry);
    return typeof item?.login === "string" &&
      item.login.toLowerCase() === login.toLowerCase();
  });
};

const hasLabel = (value: unknown, label: string): boolean => {
  const entries = Array.isArray(value) ? value : [];
  return entries.some((entry) => {
    const name = typeof entry === "string" ? entry : record(entry)?.name;
    return typeof name === "string" && name.toLowerCase() === label.toLowerCase();
  });
};

/**
 * Executes one action through an installation-scoped Octokit client.
 *
 * Every attempt reads the remote conversation before deciding whether a write
 * is necessary. This is deliberately repeated by the retry wrapper: if GitHub
 * applied a write but its response was lost, the next attempt observes the
 * requested state and returns a reconciled no-op instead of issuing a blind
 * duplicate write. The preflight read also validates issue/pull-request type
 * for every action, including assignment and labels.
 */
export const executeGitHubAction = async (
  octokit: InstallationOctokit,
  input: ActionExecutionInput
): Promise<ActionExecutionResult> => {
  const { owner, repo, issueNumber, action } = input;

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

  if (action === "issue.assign" || action === "issue.unassign") {
    if (!input.login) {
      throw new Error("assign/unassign requires a login");
    }

    const assigned = hasLogin(record(current.data)?.assignees, input.login);
    const shouldAssign = action === "issue.assign";
    if (assigned === shouldAssign) {
      return { action, noop: true, login: input.login };
    }

    if (shouldAssign) {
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

    const attached = hasLabel(record(current.data)?.labels, input.label);
    const shouldAdd = action === "issue.add_label";
    if (attached === shouldAdd) {
      return { action, noop: true, label: input.label };
    }

    if (shouldAdd) {
      await octokit.rest.issues.addLabels({
        owner,
        repo,
        issue_number: issueNumber,
        labels: [input.label]
      });
      return { action, noop: false, label: input.label };
    }

    await octokit.rest.issues.removeLabel({
      owner,
      repo,
      issue_number: issueNumber,
      name: input.label
    });
    return { action, noop: false, label: input.label };
  }

  const desiredState: "open" | "closed" = action.endsWith(".close")
    ? "closed"
    : "open";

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
