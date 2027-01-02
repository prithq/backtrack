import { prisma } from "../repository-access.js";
import { actionTargetType, type ActionCode } from "@backtrack/github";

import { ACTION_TO_DB, TARGET_TO_DB } from "../actions/policy.js";
import { evaluatePolicy } from "../policy/evaluator.js";
import { loadPolicyCandidateForIssue } from "../policy/intelligence.js";
import {
  policyConfigSchema,
  type PolicyConfig
} from "../policy/schema.js";
import {
  actionFingerprint,
  policyRuleEvidenceSignature
} from "../policy/signature.js";
import type { PolicyRuleResult } from "../policy/types.js";
import { recommendationIsFresh } from "./validation.js";
import type {
  RecommendationValidation,
  RecommendationValidationStatus,
  ValidatedExecutionAction
} from "./types.js";

const permissionsMap = (value: unknown): Record<string, string> | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string"
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
};

const storedRuleResults = (value: unknown): PolicyRuleResult[] =>
  Array.isArray(value)
    ? (value.filter(
        (entry): entry is PolicyRuleResult =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { ruleId?: unknown }).ruleId === "string"
      ) as PolicyRuleResult[])
    : [];

const localState = (issue: {
  state: string;
  pullRequest: { state: string; merged: boolean } | null;
}): "open" | "closed" | "merged" => {
  if (issue.pullRequest?.merged) return "merged";
  if (issue.pullRequest?.state === "CLOSED" || issue.state === "CLOSED") {
    return "closed";
  }
  return "open";
};

const fail = (
  base: Omit<RecommendationValidation, "status" | "valid" | "reasons">,
  status: RecommendationValidationStatus,
  reason: string | string[]
): RecommendationValidation => ({
  ...base,
  status,
  valid: false,
  reasons: Array.isArray(reason) ? reason : [reason]
});

export interface ValidateRecommendationInput {
  organizationId: string;
  repositoryId: string;
  evaluationId: string;
  ruleId: string;
  expectedEvidenceSignature?: string;
  expectedActionFingerprint?: string;
  now?: Date;
}

/**
 * Re-fetches the resource and relevant evidence, re-evaluates the active policy
 * revision, and verifies the exact rule/evidence/action binding. This function
 * never writes and never calls GitHub.
 */
export const validatePolicyRecommendation = async (
  input: ValidateRecommendationInput
): Promise<RecommendationValidation> => {
  const now = input.now ?? new Date();
  const base = {
    organizationId: input.organizationId,
    repositoryId: input.repositoryId,
    evaluationId: input.evaluationId,
    policyRevisionId: "",
    ruleId: input.ruleId,
    issueId: "",
    resource: null,
    evaluationEvaluatedAt: null,
    freshEvaluatedAt: now,
    ruleResult: null,
    storedRuleResult: null,
    candidate: null,
    action: null,
    evidenceSignature: null,
    storedEvidenceSignature: null,
    actionFingerprint: null
  } satisfies Omit<RecommendationValidation, "status" | "valid" | "reasons">;

  const evaluation = await prisma.policyEvaluation.findFirst({
    where: {
      id: input.evaluationId,
      organizationId: input.organizationId,
      repositoryId: input.repositoryId
    },
    select: {
      id: true,
      policyRevisionId: true,
      issueId: true,
      resourceKind: true,
      evaluatedAt: true,
      executed: true,
      status: true,
      results: true
    }
  });
  if (!evaluation) {
    return fail(base, "not_found", "The policy evaluation was not found in this repository.");
  }

  const scoped = {
    ...base,
    policyRevisionId: evaluation.policyRevisionId,
    issueId: evaluation.issueId,
    evaluationEvaluatedAt: evaluation.evaluatedAt
  };

  if (evaluation.executed !== false) {
    return fail(
      scoped,
      "evaluation_simulated",
      "Only simulated policy evaluations can produce an execution."
    );
  }
  if (evaluation.status === "FAILED") {
    return fail(scoped, "unavailable", "The policy evaluation failed and cannot be approved.");
  }
  if (!recommendationIsFresh(evaluation.evaluatedAt, now)) {
    return fail(
      scoped,
      "stale_recommendation",
      "The policy evaluation is too old. Run a new shadow evaluation before executing."
    );
  }

  const stored = storedRuleResults(evaluation.results);
  const storedRule =
    stored.find((entry) => entry.ruleId === input.ruleId) ?? null;
  if (!storedRule) {
    return fail(scoped, "rule_missing", "The evaluated rule is not present in the evaluation.");
  }
  const storedSignature =
    storedRule.evidenceSignature ?? policyRuleEvidenceSignature(storedRule);

  const repository = await prisma.repository.findFirst({
    where: {
      id: input.repositoryId,
      organizationId: input.organizationId
    },
    select: {
      id: true,
      availability: true,
      isActive: true,
      isArchived: true,
      installation: {
        select: {
          status: true,
          deletedAt: true,
          permissions: true
        }
      },
      policy: {
        select: {
          status: true,
          currentRevisionId: true
        }
      }
    }
  });
  if (!repository) {
    return fail(scoped, "not_found", "The repository was not found in this workspace.");
  }

  const repositoryAvailable =
    repository.isActive && repository.availability === "AVAILABLE" && !repository.isArchived;
  const installationActive =
    repository.installation.status === "ACTIVE" &&
    repository.installation.deletedAt === null;
  if (!repositoryAvailable || !installationActive) {
    return fail(
      { ...scoped, storedEvidenceSignature: storedSignature },
      "unavailable",
      "The repository or GitHub App installation is not currently available."
    );
  }

  if (
    repository.policy?.status !== "VALID" ||
    repository.policy.currentRevisionId !== evaluation.policyRevisionId
  ) {
    return fail(
      { ...scoped, storedEvidenceSignature: storedSignature },
      "policy_changed",
      "The policy revision that produced this recommendation is no longer active."
    );
  }

  const revision = await prisma.policyRevision.findFirst({
    where: {
      id: evaluation.policyRevisionId,
      organizationId: input.organizationId,
      repositoryId: input.repositoryId
    },
    select: {
      id: true,
      contentSha: true,
      commitSha: true,
      schemaVersion: true,
      status: true,
      config: true
    }
  });
  if (!revision || revision.status !== "VALID") {
    return fail(
      { ...scoped, storedEvidenceSignature: storedSignature },
      "policy_changed",
      "The active policy revision is not valid."
    );
  }

  const parsedConfig = policyConfigSchema.safeParse(revision.config);
  if (!parsedConfig.success) {
    return fail(
      { ...scoped, storedEvidenceSignature: storedSignature },
      "policy_changed",
      "The active policy configuration could not be read."
    );
  }
  const config: PolicyConfig = parsedConfig.data;
  const rule = config.rules.find((entry) => entry.id === input.ruleId);
  if (!rule) {
    return fail(
      { ...scoped, storedEvidenceSignature: storedSignature },
      "rule_missing",
      "The rule is no longer present in the active policy revision."
    );
  }
  if (!rule.enabled) {
    return fail(
      { ...scoped, storedEvidenceSignature: storedSignature },
      "rule_disabled",
      "The rule is disabled in the active policy revision."
    );
  }
  if (!rule.action) {
    return fail(
      { ...scoped, storedEvidenceSignature: storedSignature },
      "action_changed",
      "The rule no longer proposes an executable action."
    );
  }

  const candidate = await loadPolicyCandidateForIssue(
    input.organizationId,
    input.repositoryId,
    evaluation.issueId,
    now
  );
  if (!candidate) {
    return fail(
      { ...scoped, storedEvidenceSignature: storedSignature },
      "unavailable",
      "The resource or its evidence could not be loaded."
    );
  }

  const target = await prisma.issue.findFirst({
    where: {
      id: evaluation.issueId,
      organizationId: input.organizationId,
      repositoryId: input.repositoryId
    },
    select: {
      state: true,
      remoteUpdatedAt: true,
      pullRequest: { select: { state: true, merged: true } }
    }
  });
  if (!target) {
    return fail(
      {
        ...scoped,
        storedEvidenceSignature: storedSignature,
        candidate,
        resource: candidate.resource
      },
      "unavailable",
      "The target conversation no longer exists."
    );
  }

  const permissions = permissionsMap(repository.installation.permissions);
  const output = evaluatePolicy({
    policy: config,
    revision: {
      id: revision.id,
      contentSha: revision.contentSha,
      commitSha: revision.commitSha,
      schemaVersion: revision.schemaVersion ?? 1
    },
    resource: candidate.resource,
    intelligence: candidate.intelligence,
    installationPermissions: permissions,
    repositoryAvailable,
    installationActive,
    now
  });
  const freshRule = output.results.find((result) => result.ruleId === input.ruleId) ?? null;
  if (!freshRule) {
    return fail(
      {
        ...scoped,
        storedEvidenceSignature: storedSignature,
        candidate
      },
      "rule_missing",
      "The rule could not be re-evaluated."
    );
  }

  const freshSignature =
    freshRule.evidenceSignature ?? policyRuleEvidenceSignature(freshRule);
  const baseWithSignatures = {
    ...scoped,
    storedEvidenceSignature: storedSignature,
    evidenceSignature: freshSignature,
    candidate,
    resource: candidate.resource,
    ruleResult: freshRule,
    storedRuleResult: storedRule
  };

  if (freshRule.status === "not_matched") {
    return fail(baseWithSignatures, "not_matched", "The rule no longer matches current evidence.");
  }
  if (freshRule.status === "insufficient_evidence") {
    return fail(
      baseWithSignatures,
      "insufficient_evidence",
      "Current evidence is insufficient to revalidate the recommendation."
    );
  }
  if (freshRule.status === "blocked") {
    return fail(
      baseWithSignatures,
      "blocked",
      freshRule.blockedReasons.length > 0
        ? freshRule.blockedReasons
        : ["The action is blocked by current safety checks."]
    );
  }
  if (!freshRule.matched) {
    return fail(baseWithSignatures, "not_matched", "The rule did not match.");
  }

  const expectedEvidence = input.expectedEvidenceSignature ?? storedSignature;
  if (expectedEvidence !== storedSignature) {
    return fail(
      baseWithSignatures,
      "evidence_changed",
      "The approval is bound to a different evaluation evidence signature."
    );
  }
  if (freshSignature !== storedSignature) {
    return fail(
      baseWithSignatures,
      "evidence_changed",
      "The recommendation's evidence changed after the evaluation."
    );
  }

  const expectedState = localState(target);
  const expectedUpdatedAt = target.remoteUpdatedAt.toISOString();
  const actionCode = rule.action.type as ActionCode;
  const targetType = actionTargetType(actionCode);
  const computedFingerprint = actionFingerprint({
    evaluationId: evaluation.id,
    policyRevisionId: evaluation.policyRevisionId,
    issueId: evaluation.issueId,
    action: rule.action.type,
    targetType,
    login: rule.action.login ?? null,
    label: rule.action.label ?? null,
    expectedState,
    expectedUpdatedAt
  });

  if (
    input.expectedActionFingerprint &&
    input.expectedActionFingerprint !== computedFingerprint
  ) {
    return fail(
      { ...baseWithSignatures, actionFingerprint: computedFingerprint },
      "action_changed",
      "The proposed action, target, or target state changed after approval."
    );
  }

  if (
    freshRule.proposedAction &&
    freshRule.proposedAction.type !== rule.action.type
  ) {
    return fail(
      { ...baseWithSignatures, actionFingerprint: computedFingerprint },
      "action_changed",
      "The re-evaluated action does not match the approved action."
    );
  }

  const action: ValidatedExecutionAction = {
    action: actionCode,
    databaseAction: ACTION_TO_DB[actionCode],
    targetType,
    databaseTargetType: TARGET_TO_DB[targetType],
    login: rule.action.login ?? null,
    label: rule.action.label ?? null,
    expectedState,
    expectedUpdatedAt,
    requestPayload: {
      ...(actionCode === "issue.assign" || actionCode === "issue.unassign"
        ? { login: rule.action.login }
        : {}),
      ...(actionCode === "issue.add_label" || actionCode === "issue.remove_label"
        ? { label: rule.action.label }
        : {})
    }
  };

  return {
    ...baseWithSignatures,
    actionFingerprint: computedFingerprint,
    action,
    status: "valid",
    valid: true,
    reasons: []
  };
};
