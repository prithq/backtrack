import type { GitHubActionTargetType, GitHubActionType } from "@backtrack/database";

import type { PolicyRuleResult } from "../policy/types.js";
import type { PolicyCandidate } from "../policy/intelligence.js";
import type { PolicyResourceInput } from "../policy/types.js";
import type { ExecutionSafetyResult } from "./actions.js";

export type RecommendationValidationStatus =
  | "valid"
  | "not_found"
  | "evaluation_simulated"
  | "stale_recommendation"
  | "policy_changed"
  | "rule_missing"
  | "rule_disabled"
  | "not_matched"
  | "insufficient_evidence"
  | "blocked"
  | "unavailable"
  | "evidence_changed"
  | "action_changed";

export interface ValidatedExecutionAction {
  action: import("@backtrack/github").ActionCode;
  databaseAction: GitHubActionType;
  targetType: import("@backtrack/github").ActionTargetType;
  databaseTargetType: GitHubActionTargetType;
  login: string | null;
  label: string | null;
  expectedState: "open" | "closed" | "merged";
  expectedUpdatedAt: string;
  requestPayload: Record<string, unknown>;
}

export interface RecommendationValidation {
  status: RecommendationValidationStatus;
  valid: boolean;
  reasons: string[];
  organizationId: string;
  repositoryId: string;
  evaluationId: string;
  policyRevisionId: string;
  ruleId: string;
  issueId: string;
  resource: PolicyResourceInput | null;
  evaluationEvaluatedAt: Date | null;
  freshEvaluatedAt: Date;
  ruleResult: PolicyRuleResult | null;
  storedRuleResult: PolicyRuleResult | null;
  candidate: PolicyCandidate | null;
  action: ValidatedExecutionAction | null;
  evidenceSignature: string | null;
  storedEvidenceSignature: string | null;
  actionFingerprint: string | null;
}

export interface PolicyExecutionCreationInput {
  validation: RecommendationValidation;
  actorUserId: string;
  mode: "HUMAN" | "AUTOMATED";
  idempotencyKey: string;
  dedupeKey?: string | null;
  safety: ExecutionSafetyResult;
  now: Date;
}

export interface PolicyExecutionCreationResult {
  execution: {
    id: string;
    status: string;
    activeLockKey: string | null;
    maintenanceActionId: string | null;
    mode: string;
    createdAt: string;
  };
  action: {
    id: string;
    status: string;
    action: string;
    targetNumber: number;
  } | null;
  replayed: boolean;
}
