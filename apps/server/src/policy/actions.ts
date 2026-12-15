import {
  ACTION_CODES,
  actionTargetType,
  reversalFor,
  type ActionCode,
  type ActionTargetType
} from "@backtrack/github";

import { ACTION_LABELS } from "../actions/policy.js";
import type {
  PolicyActionConfig,
  PolicyMode,
  PolicyTrustLevel
} from "./schema.js";

/**
 * The action capability registry used by policy evaluation.
 *
 * It is derived from the existing GitHub action registry, not a second
 * execution system. Stage 11 deliberately sets automatic execution to false and
 * requires human approval for every action. The evaluator can only classify
 * what would be recommended; it cannot dispatch anything.
 */
export const POLICY_SAFETY_VERSION = "policy-safety/v1";
export const AUTONOMOUS_EXECUTION_ENABLED = false;

export interface PolicyActionDefinition {
  code: ActionCode;
  label: string;
  requiredPermission: string;
  requiredLevel: "write";
  targetType: ActionTargetType;
  reversible: boolean;
  undoAvailable: boolean;
  automaticExecutionSupported: false;
  humanApprovalRequired: true;
  safetyClass: "reversible_write" | "irreversible_write";
}

const definition = (code: ActionCode): PolicyActionDefinition => {
  const reversal = reversalFor(code);
  return {
    code,
    label: ACTION_LABELS[code],
    requiredPermission: "issues",
    requiredLevel: "write",
    targetType: actionTargetType(code),
    reversible: reversal !== null,
    undoAvailable: reversal !== null,
    automaticExecutionSupported: false,
    humanApprovalRequired: true,
    safetyClass: reversal !== null ? "reversible_write" : "irreversible_write"
  };
};

export const POLICY_ACTION_REGISTRY: Record<ActionCode, PolicyActionDefinition> =
  Object.fromEntries(ACTION_CODES.map((code) => [code, definition(code)])) as Record<
    ActionCode,
    PolicyActionDefinition
  >;

export type PolicyExecutionEligibility =
  | "none"
  | "maintainer_approval"
  | "blocked";

export interface PolicyActionSafety {
  registered: boolean;
  permissionGranted: boolean;
  targetSupported: boolean;
  reversible: boolean;
  automaticExecutionSupported: false;
  humanApprovalRequired: true;
  effectivePermission: "observe" | "suggest";
  executionEligibility: PolicyExecutionEligibility;
  blockedReasons: string[];
  simulationOnly: boolean;
}

export interface PolicyActionSafetyInput {
  action: PolicyActionConfig;
  resourceKind: "issue" | "pull";
  mode: PolicyMode;
  configuredTrust: PolicyTrustLevel;
  installationPermissions: Record<string, string> | null;
  repositoryAvailable: boolean;
  installationActive: boolean;
}

const TRUST_CAP: Record<PolicyTrustLevel, "observe" | "suggest"> = {
  observe: "observe",
  suggest: "suggest",
  act_with_undo: "suggest",
  act: "suggest"
};

export const evaluateActionSafety = (
  input: PolicyActionSafetyInput
): PolicyActionSafety => {
  const blockedReasons: string[] = [];
  const registered = input.action.type in POLICY_ACTION_REGISTRY;
  const definition = registered
    ? POLICY_ACTION_REGISTRY[input.action.type as ActionCode]
    : null;

  if (!registered || !definition) {
    return {
      registered: false,
      permissionGranted: false,
      targetSupported: false,
      reversible: false,
      automaticExecutionSupported: false,
      humanApprovalRequired: true,
      effectivePermission: "observe",
      executionEligibility: "blocked",
      blockedReasons: ["The action is not in the registered action set."],
      simulationOnly: input.mode === "shadow"
    };
  }

  let hardBlocked = false;

  if (!input.repositoryAvailable) {
    hardBlocked = true;
    blockedReasons.push("The repository is paused, removed, or unavailable.");
  }
  if (!input.installationActive) {
    hardBlocked = true;
    blockedReasons.push("The GitHub App installation is not active.");
  }

  const targetSupported =
    definition.targetType === "issue"
      ? input.resourceKind === "issue"
      : input.resourceKind === "pull";
  if (!targetSupported) {
    hardBlocked = true;
    blockedReasons.push(
      `${input.action.type} cannot target a ${input.resourceKind === "pull" ? "pull request" : "issue"}.`
    );
  }

  const permissionGranted =
    input.installationPermissions?.[definition.requiredPermission] ===
    definition.requiredLevel;
  if (!permissionGranted) {
    hardBlocked = true;
    blockedReasons.push(
      `The GitHub App needs ${definition.requiredPermission}: ${definition.requiredLevel}.`
    );
  }

  if (!definition.reversible && input.configuredTrust === "act_with_undo") {
    hardBlocked = true;
    blockedReasons.push("act_with_undo requires an implemented safe undo.");
  }

  if (
    input.configuredTrust === "act" ||
    input.configuredTrust === "act_with_undo"
  ) {
    blockedReasons.push(
      "Automatic execution is not enabled in Stage 11. The recommendation requires maintainer approval."
    );
  }

  if (input.mode === "disabled") {
    hardBlocked = true;
    blockedReasons.push("The policy mode is disabled.");
  }

  const effectivePermission = hardBlocked
    ? "observe"
    : TRUST_CAP[input.configuredTrust];

  return {
    registered: true,
    permissionGranted,
    targetSupported,
    reversible: definition.reversible,
    automaticExecutionSupported: false,
    humanApprovalRequired: true,
    effectivePermission,
    executionEligibility:
      hardBlocked
        ? "blocked"
        : effectivePermission === "suggest"
          ? "maintainer_approval"
          : "none",
    blockedReasons,
    simulationOnly: input.mode === "shadow"
  };
};
