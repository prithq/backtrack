import type {
  PolicyMode,
  PolicyTrustLevel,
  PolicyConfig,
  PolicyRuleConfig
} from "./schema.js";
import type {
  PolicyActionSafety,
  PolicyExecutionEligibility
} from "./actions.js";

export type PolicyRuleStatus =
  | "matched"
  | "not_matched"
  | "insufficient_evidence"
  | "blocked"
  | "disabled";

export interface PolicyConditionResult {
  condition: string;
  /** True matched, false did not match, null means evidence unavailable. */
  matched: boolean | null;
  detail: string;
}

export interface PolicyEvidenceRef {
  source: "resource" | "quality" | "staleness" | "relationship";
  ref: string;
  detail: string;
}

export interface PolicyProposedAction {
  type: string;
  label: string;
  login: string | null;
  target: string | null;
}

export interface PolicyRuleResult {
  ruleId: string;
  description: string;
  enabled: boolean;
  index: number;
  status: PolicyRuleStatus;
  matched: boolean;
  conditions: PolicyConditionResult[];
  evidenceRefs: PolicyEvidenceRef[];
  /** Stable hash of the rule's conditions and evidence references. */
  evidenceSignature: string;
  configuredTrust: PolicyTrustLevel;
  effectivePermission: "observe" | "suggest";
  executionEligibility: PolicyExecutionEligibility;
  proposedAction: PolicyProposedAction | null;
  actionSafety: PolicyActionSafety | null;
  simulated: boolean;
  executed: false;
  blockedReasons: string[];
  reason: string;
  policyRevisionId: string;
  policySchemaVersion: number;
}

export interface PolicyIntelligenceFinding {
  code: string;
  confidence: "high" | "moderate" | "low";
  status: string;
}

export interface PolicyIntelligenceRelationship {
  key: string;
  type: string;
  confidence: "high" | "moderate" | "low";
  status: string;
}

export interface PolicyResourceInput {
  id: string;
  kind: "issue" | "pull";
  number: number;
  title: string;
  htmlUrl: string;
  state: string;
  labels: string[];
}

export interface PolicyIntelligenceInput {
  qualityAvailable: boolean;
  qualityFindings: PolicyIntelligenceFinding[];
  qualityStatus: string | null;
  stalenessAvailable: boolean;
  stalenessState: string | null;
  stalenessConfidence: "high" | "moderate" | "low" | null;
  waitingSinceDays: number | null;
  relationshipsAvailable: boolean;
  relationships: PolicyIntelligenceRelationship[];
}

export interface PolicyRevisionRef {
  id: string;
  contentSha: string;
  commitSha: string | null;
  schemaVersion: number;
}

export interface PolicyEvaluationInput {
  policy: PolicyConfig;
  revision: PolicyRevisionRef;
  resource: PolicyResourceInput;
  intelligence: PolicyIntelligenceInput;
  installationPermissions: Record<string, string> | null;
  repositoryAvailable: boolean;
  installationActive: boolean;
  now: Date;
}

export interface PolicyEvaluationOutput {
  results: PolicyRuleResult[];
  matchedCount: number;
  insufficientCount: number;
  blockedCount: number;
  simulatedCount: number;
  executed: false;
  evaluatedAt: string;
  conflict: { ruleIds: string[]; actions: string[] } | null;
}

export type PolicyStatus =
  | "not_synced"
  | "valid"
  | "invalid"
  | "missing"
  | "permission_required"
  | "unavailable";

export interface PolicyRuleSummary {
  id: string;
  description: string;
  enabled: boolean;
  trust: PolicyTrustLevel;
  condition: string;
  action: { type: string; label: string; login: string | null } | null;
}

export interface PolicyRevisionSummary {
  id: string;
  status: "valid" | "invalid";
  contentSha: string;
  commitSha: string | null;
  schemaVersion: number | null;
  mode: PolicyMode | null;
  sourceBytes: number;
  validationVersion: string;
  errors: { path: string; message: string; code: string }[];
  createdAt: string;
}

export interface RepositoryPolicyDto {
  repository: { id: string; name: string; fullName: string; defaultBranch: string };
  status: PolicyStatus;
  sourcePath: string;
  sourceBranch: string;
  mode: PolicyMode | null;
  defaults: { trust: PolicyTrustLevel } | null;
  rules: PolicyRuleSummary[];
  revision: PolicyRevisionSummary | null;
  lastValidRevision: PolicyRevisionSummary | null;
  revisions: PolicyRevisionSummary[];
  active: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  stale: boolean;
  source: string | null;
  lastValidSource: string | null;
  validationErrors: { path: string; message: string; code: string }[];
  permissions: {
    known: boolean;
    contentsRead: boolean;
    issuesWrite: boolean;
    permissionsUpdatedAt: string | null;
  };
  safety: {
    version: string;
    shadowOnly: true;
    autonomousExecutionEnabled: false;
    maximumEffectivePermission: "suggest";
    limitations: string[];
  };
}

export interface PolicyEvaluationRuleDto extends PolicyRuleResult {}

export interface PolicyEvaluationDto {
  id: string;
  runId: string;
  evaluatedAt: string;
  resource: {
    id: string;
    kind: "issue" | "pull";
    number: number;
    title: string;
    htmlUrl: string;
  };
  policyRevision: PolicyRevisionRef;
  status: "evaluated" | "partial" | "failed";
  matched: boolean;
  simulated: boolean;
  executed: false;
  rulesEvaluated: number;
  matchedCount: number;
  insufficientCount: number;
  rules: PolicyEvaluationRuleDto[];
}

export interface PolicyValidationResponse {
  valid: boolean;
  errors: { path: string; message: string; code: string }[];
  summary: {
    mode: PolicyMode;
    defaults: { trust: PolicyTrustLevel };
    ruleCount: number;
    rules: PolicyRuleSummary[];
  } | null;
}

export interface PolicyEvaluationRunDto {
  id: string;
  repositoryId: string;
  policyRevision: PolicyRevisionRef;
  trigger: "manual" | "sync" | "schedule";
  status: "completed" | "partial" | "failed";
  evaluatedCount: number;
  matchedCount: number;
  simulatedCount: number;
  blockedCount: number;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface PolicyEvaluationPageDto {
  items: PolicyEvaluationDto[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  run: PolicyEvaluationRunDto | null;
  summary: {
    scope: "latest_run" | "returned_page";
    runId: string | null;
    evaluated: number;
    matched: number;
    insufficient: number;
    blocked: number;
    simulated: number;
    executed: 0;
  };
}

export const POLICY_DTO_VERSION = "repository-policy/v1";
export const POLICY_EVALUATION_VERSION = "policy-evaluation/v1";

export type { PolicyRuleConfig };
