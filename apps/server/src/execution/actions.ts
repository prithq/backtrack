import {
  POLICY_ACTION_REGISTRY,
  type PolicyActionDefinition
} from "../policy/actions.js";
import type { PolicyActionConfig, PolicyTrustLevel } from "../policy/schema.js";

/**
 * Stage 12 execution safety.
 *
 * This is a second *decision* layer over the same central action registry, not
 * a second executor. It answers whether a proposed recommendation may be
 * approved or automatically executed. The existing action service/worker still
 * performs every write.
 */

export const EXECUTION_SAFETY_VERSION = "execution-safety/v1";
export const STAGE12_AUTOMATION_ACTION_CODES = [
  "issue.add_label",
  "issue.remove_label"
] as const;

export type ExecutionMode = "human" | "automated";
export type ExecutionEligibility = "human_approval" | "automatic" | "blocked";

export interface ExecutionAutomationContext {
  globalEnabled: boolean;
  workspaceEnabled: boolean;
  repositoryEnabled: boolean;
  ruleEnabled: boolean;
  budgetAvailable: boolean;
  circuitClosed: boolean;
}

export interface ExecutionSafetyInput {
  action: PolicyActionConfig;
  resourceKind: "issue" | "pull";
  mode: ExecutionMode;
  configuredTrust: PolicyTrustLevel;
  repositoryAvailable: boolean;
  installationActive: boolean;
  installationPermissions: Record<string, string> | null;
  policyRevisionActive: boolean;
  ruleEnabled: boolean;
  evidenceFresh: boolean;
  approvalValid: boolean;
  automation: ExecutionAutomationContext;
}

export interface ExecutionSafetyResult {
  version: string;
  registered: boolean;
  definition: PolicyActionDefinition | null;
  eligibility: ExecutionEligibility;
  automatic: boolean;
  requiresHumanApproval: boolean;
  permissionGranted: boolean;
  targetSupported: boolean;
  reversible: boolean;
  risk: "low" | "medium" | "high";
  compensation: "none" | "state_only";
  compensationLimitations: string[];
  blockedReasons: string[];
}

export const evaluateExecutionSafety = (
  input: ExecutionSafetyInput
): ExecutionSafetyResult => {
  const definition = POLICY_ACTION_REGISTRY[input.action.type] ?? null;
  const blockedReasons: string[] = [];

  if (!definition) {
    return {
      version: EXECUTION_SAFETY_VERSION,
      registered: false,
      definition: null,
      eligibility: "blocked",
      automatic: false,
      requiresHumanApproval: true,
      permissionGranted: false,
      targetSupported: false,
      reversible: false,
      risk: "high",
      compensation: "none",
      compensationLimitations: [],
      blockedReasons: ["The action is not in the registered action set."]
    };
  }

  if (!input.repositoryAvailable) {
    blockedReasons.push("The repository is paused, removed, or unavailable.");
  }
  if (!input.installationActive) {
    blockedReasons.push("The GitHub App installation is not active.");
  }

  const targetSupported =
    definition.targetType === "issue"
      ? input.resourceKind === "issue"
      : input.resourceKind === "pull";
  if (!targetSupported) {
    blockedReasons.push(
      `${input.action.type} cannot target ${
        input.resourceKind === "pull" ? "a pull request" : "an issue"
      }.`
    );
  }

  const permissionGranted =
    input.installationPermissions?.[definition.requiredPermission] ===
    definition.requiredLevel;
  if (!permissionGranted) {
    blockedReasons.push(
      `The GitHub App needs ${definition.requiredPermission}: ${definition.requiredLevel}.`
    );
  }

  if (!input.policyRevisionActive) {
    blockedReasons.push("The policy revision that produced this recommendation is no longer active.");
  }
  if (!input.ruleEnabled) {
    blockedReasons.push("The policy rule is disabled or no longer present.");
  }
  if (!input.evidenceFresh) {
    blockedReasons.push("The supporting evidence changed after the recommendation was produced.");
  }

  if (input.mode === "human") {
    if (!input.approvalValid) {
      blockedReasons.push("The approval is expired, invalid, or bound to different evidence.");
    }
  } else {
    if (input.configuredTrust !== "act_with_undo") {
      blockedReasons.push(
        "Automatic execution is only supported for rules configured with act_with_undo. Act remains unsupported."
      );
    }
    if (!definition.automationEligible) {
      blockedReasons.push(
        "This action is not eligible for automation in Stage 12. It requires human approval."
      );
    }
    if (!input.automation.globalEnabled) {
      blockedReasons.push("Global automation is disabled.");
    }
    if (!input.automation.workspaceEnabled) {
      blockedReasons.push("Workspace automation is disabled.");
    }
    if (!input.automation.repositoryEnabled) {
      blockedReasons.push("Repository automation is disabled.");
    }
    if (!input.automation.ruleEnabled) {
      blockedReasons.push("Automation is not enabled for this policy rule.");
    }
    if (!input.automation.budgetAvailable) {
      blockedReasons.push("An execution budget or concurrency limit would be exceeded.");
    }
    if (!input.automation.circuitClosed) {
      blockedReasons.push("Automation is suspended by the circuit breaker.");
    }
  }

  const eligible = blockedReasons.length === 0;
  return {
    version: EXECUTION_SAFETY_VERSION,
    registered: true,
    definition,
    eligibility: !eligible
      ? "blocked"
      : input.mode === "automated"
        ? "automatic"
        : "human_approval",
    automatic: eligible && input.mode === "automated",
    requiresHumanApproval: input.mode === "human" || !eligible,
    permissionGranted,
    targetSupported,
    reversible: definition.reversible,
    risk: definition.risk,
    compensation: definition.compensation,
    compensationLimitations: definition.compensationLimitations,
    blockedReasons
  };
};
