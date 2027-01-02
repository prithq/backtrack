import {
  POLICY_ACTION_REGISTRY,
  evaluateActionSafety,
  type PolicyActionSafety
} from "./actions.js";
import type {
  PolicyEvaluationInput,
  PolicyEvaluationOutput,
  PolicyProposedAction,
  PolicyRuleResult,
  PolicyRuleStatus
} from "./types.js";
import type {
  PolicyRuleConfig,
  PolicyTrustLevel,
  QualityFindingCode
} from "./schema.js";
import { policyRuleEvidenceSignature } from "./signature.js";

const CONFIDENCE_RANK = { low: 1, moderate: 2, high: 3 } as const;

const meetsConfidence = (
  value: "high" | "moderate" | "low" | null,
  minimum: "high" | "moderate" | "low" | undefined
): boolean => {
  if (!minimum) return true;
  if (!value) return false;
  return CONFIDENCE_RANK[value] >= CONFIDENCE_RANK[minimum];
};

const condition = (
  name: string,
  matched: boolean | null,
  detail: string
): { condition: string; matched: boolean | null; detail: string } => ({
  condition: name,
  matched,
  detail
});

const trustFor = (
  rule: PolicyRuleConfig,
  defaults: PolicyTrustLevel
): PolicyTrustLevel => rule.trust ?? defaults;

const actionProposal = (
  rule: PolicyRuleConfig
): PolicyProposedAction | null => {
  if (!rule.action) return null;
  const definition = POLICY_ACTION_REGISTRY[rule.action.type];
  return {
    type: rule.action.type,
    label: definition?.label ?? rule.action.type,
    login: rule.action.login ?? null,
    target: rule.action.label ?? null
  };
};

const statusForConditions = (
  conditions: { matched: boolean | null }[]
): "matched" | "not_matched" | "insufficient_evidence" => {
  if (conditions.some((entry) => entry.matched === false)) return "not_matched";
  if (conditions.some((entry) => entry.matched === null)) {
    return "insufficient_evidence";
  }
  return "matched";
};

const evaluateRule = (
  rule: PolicyRuleConfig,
  index: number,
  input: PolicyEvaluationInput
): Omit<PolicyRuleResult, "evidenceSignature"> => {
  const configuredTrust = trustFor(rule, input.policy.defaults?.trust ?? "observe");
  const base = {
    ruleId: rule.id,
    description: rule.description,
    enabled: rule.enabled,
    index,
    matched: false,
    configuredTrust,
    effectivePermission: "observe" as const,
    executionEligibility: "none" as const,
    proposedAction: null,
    actionSafety: null,
    simulated: false,
    executed: false as const,
    blockedReasons: [] as string[],
    policyRevisionId: input.revision.id,
    policySchemaVersion: input.revision.schemaVersion
  };

  if (!rule.enabled) {
    return {
      ...base,
      status: "disabled",
      conditions: [
        condition("rule.enabled", false, "The rule is disabled in the policy file.")
      ],
      evidenceRefs: [],
      reason: "The rule is disabled and was not evaluated."
    };
  }

  const conditions: PolicyRuleResult["conditions"] = [];
  const evidenceRefs: PolicyRuleResult["evidenceRefs"] = [];

  const resource = rule.when.resource;
  if (resource?.kind) {
    const kindMatches = resource.kind === input.resource.kind;
    conditions.push(
      condition(
        "resource.kind",
        kindMatches,
        `Resource is ${input.resource.kind}; rule requires ${resource.kind}.`
      )
    );
  }

  if (resource?.labels_any && resource.labels_any.length > 0) {
    const labels = new Set(input.resource.labels.map((label) => label.toLowerCase()));
    const matches = resource.labels_any.filter((label) =>
      labels.has(label.toLowerCase())
    );
    conditions.push(
      condition(
        "resource.labels_any",
        matches.length > 0,
        matches.length > 0
          ? `Matched labels: ${matches.join(", ")}.`
          : `None of the labels were present: ${resource.labels_any.join(", ")}.`
      )
    );
    if (matches.length > 0) {
      evidenceRefs.push({
        source: "resource",
        ref: `labels:${matches.join(",")}`,
        detail: `Resource labels include ${matches.join(", ")}.`
      });
    }
  }

  const intelligence = rule.when.intelligence;

  if (intelligence.type === "contribution_quality") {
    if (!input.intelligence.qualityAvailable) {
      conditions.push(
        condition(
          "intelligence.contribution_quality",
          null,
          "Contribution-quality evidence could not be loaded for this resource."
        )
      );
    } else {
      const findings = input.intelligence.qualityFindings.filter(
        (finding) =>
          finding.code === (intelligence.finding as QualityFindingCode) &&
          finding.status === "open"
      );
      if (findings.length === 0) {
        conditions.push(
          condition(
            "intelligence.contribution_quality",
            false,
            `No open "${intelligence.finding}" finding is present.`
          )
        );
      } else if (
        !findings.some((finding) =>
          meetsConfidence(finding.confidence, intelligence.min_confidence)
        )
      ) {
        conditions.push(
          condition(
            "intelligence.contribution_quality",
            false,
            `The finding is present, but below the requested confidence (${intelligence.min_confidence}).`
          )
        );
      } else {
        const matched = findings.filter((finding) =>
          meetsConfidence(finding.confidence, intelligence.min_confidence)
        );
        conditions.push(
          condition(
            "intelligence.contribution_quality",
            true,
            `Open "${intelligence.finding}" finding matched at ${matched
              .map((finding) => finding.confidence)
              .join(", ")} confidence.`
          )
        );
        for (const finding of matched) {
          evidenceRefs.push({
            source: "quality",
            ref: finding.code,
            detail: `Contribution-quality finding: ${finding.code} (${finding.confidence} confidence).`
          });
        }
      }
    }
  }

  if (intelligence.type === "waiting_context") {
    if (!input.intelligence.stalenessAvailable || !input.intelligence.stalenessState) {
      conditions.push(
        condition(
          "intelligence.waiting_context",
          null,
          "Waiting-context evidence could not be loaded for this resource."
        )
      );
    } else if (input.intelligence.stalenessState !== intelligence.state) {
      conditions.push(
        condition(
          "intelligence.waiting_context",
          false,
          `Waiting state is "${input.intelligence.stalenessState}", not "${intelligence.state}".`
        )
      );
    } else if (
      !meetsConfidence(
        input.intelligence.stalenessConfidence,
        intelligence.min_confidence
      )
    ) {
      conditions.push(
        condition(
          "intelligence.waiting_context",
          false,
          `Waiting state matched, but confidence is below ${intelligence.min_confidence}.`
        )
      );
    } else if (
      intelligence.inactive_days !== undefined &&
      input.intelligence.waitingSinceDays === null
    ) {
      conditions.push(
        condition(
          "intelligence.waiting_context.inactive_days",
          null,
          "The waiting age could not be determined."
        )
      );
    } else if (
      intelligence.inactive_days !== undefined &&
      (input.intelligence.waitingSinceDays ?? 0) < intelligence.inactive_days
    ) {
      conditions.push(
        condition(
          "intelligence.waiting_context.inactive_days",
          false,
          `Only ${input.intelligence.waitingSinceDays} days have elapsed; the rule requires ${intelligence.inactive_days}.`
        )
      );
    } else {
      conditions.push(
        condition(
          "intelligence.waiting_context",
          true,
          `Waiting state "${intelligence.state}" matched${
            intelligence.inactive_days !== undefined
              ? ` after ${input.intelligence.waitingSinceDays} days`
              : ""
          }.`
        )
      );
      evidenceRefs.push({
        source: "staleness",
        ref: intelligence.state,
        detail: `Waiting context: ${intelligence.state}${
          input.intelligence.waitingSinceDays !== null
            ? `, ${input.intelligence.waitingSinceDays} days since last activity`
            : ""
        }.`
      });
    }
  }

  if (intelligence.type === "relationship") {
    if (!input.intelligence.relationshipsAvailable) {
      conditions.push(
        condition(
          "intelligence.relationship",
          null,
          "Relationship evidence could not be loaded for this resource."
        )
      );
    } else {
      const matches = input.intelligence.relationships.filter(
        (relationship) =>
          relationship.type === intelligence.relationship &&
          relationship.status !== "dismissed" &&
          meetsConfidence(relationship.confidence, intelligence.min_confidence)
      );
      if (matches.length === 0) {
        conditions.push(
          condition(
            "intelligence.relationship",
            false,
            `No "${intelligence.relationship}" relationship matched in the bounded candidate scan.`
          )
        );
      } else {
        conditions.push(
          condition(
            "intelligence.relationship",
            true,
            `Matched ${matches.length} "${intelligence.relationship}" relationship${
              matches.length === 1 ? "" : "s"
            }.`
          )
        );
        for (const match of matches) {
          evidenceRefs.push({
            source: "relationship",
            ref: match.key,
            detail: `Relationship: ${match.type} (${match.confidence} confidence).`
          });
        }
      }
    }
  }

  const conditionStatus = statusForConditions(conditions);

  if (conditionStatus === "not_matched") {
    return {
      ...base,
      status: "not_matched",
      conditions,
      evidenceRefs,
      reason: "The rule conditions did not match the current evidence."
    };
  }

  if (conditionStatus === "insufficient_evidence") {
    return {
      ...base,
      status: "insufficient_evidence",
      conditions,
      evidenceRefs,
      reason:
        "The rule could not be evaluated because required evidence is unavailable. Unknown is not treated as a negative match."
    };
  }

  const proposal = actionProposal(rule);
  if (!proposal) {
    return {
      ...base,
      status: "matched",
      matched: true,
      conditions,
      evidenceRefs,
      reason:
        "The rule matched. It records a recommendation but has no registered action intent."
    };
  }

  const safety: PolicyActionSafety = evaluateActionSafety({
    action: rule.action!,
    resourceKind: input.resource.kind,
    mode: input.policy.mode,
    configuredTrust,
    installationPermissions: input.installationPermissions,
    repositoryAvailable: input.repositoryAvailable,
    installationActive: input.installationActive
  });

  const status: PolicyRuleStatus =
    safety.executionEligibility === "blocked" ? "blocked" : "matched";

  return {
    ...base,
    status,
    matched: true,
    conditions,
    evidenceRefs,
    proposedAction: proposal,
    actionSafety: safety,
    effectivePermission: safety.effectivePermission,
    executionEligibility: safety.executionEligibility,
    blockedReasons: safety.blockedReasons,
    simulated:
      input.policy.mode === "shadow" &&
      safety.executionEligibility === "maintainer_approval",
    reason:
      status === "blocked"
        ? "The rule matched, but the action is not permitted by the safety layer."
        : safety.executionEligibility === "maintainer_approval"
          ? "The rule matched. A recommendation is simulated and requires maintainer approval."
          : "The rule matched. No automatic or approval-ready action is available."
  };
};

export const evaluatePolicy = (
  input: PolicyEvaluationInput
): PolicyEvaluationOutput => {
  const rules = input.policy.rules;
  const results: PolicyRuleResult[] = rules.map((rule, index) => {
    const result = evaluateRule(rule, index, input);
    return {
      ...result,
      evidenceSignature: policyRuleEvidenceSignature(result)
    };
  });
  const matched = results.filter((result) => result.matched);
  const withActions = matched.filter((result) => result.proposedAction !== null);
  const actionTypes = [...new Set(withActions.map((result) => result.proposedAction!.type))];

  return {
    results,
    matchedCount: matched.length,
    insufficientCount: results.filter(
      (result) => result.status === "insufficient_evidence"
    ).length,
    blockedCount: results.filter((result) => result.status === "blocked").length,
    simulatedCount: results.filter(
      (result) => result.simulated && result.proposedAction !== null
    ).length,
    executed: false,
    evaluatedAt: input.now.toISOString(),
    conflict:
      withActions.length > 1 && actionTypes.length > 1
        ? { ruleIds: withActions.map((result) => result.ruleId), actions: actionTypes }
        : null
  };
};
