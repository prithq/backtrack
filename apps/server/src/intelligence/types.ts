/**
 * Public DTOs for the maintenance intelligence API.
 *
 * These are deliberately not Prisma models: no internal ids beyond the
 * repository/conversation identifiers the client already uses, no sync state,
 * no installation internals, and no raw BigInt. Dates are ISO strings.
 */

export type HealthLabel = "Healthy" | "Steady" | "Strained" | "At risk";

export type HealthStatus = "ready" | "partial" | "stale" | "empty";

export type RepositoryState =
  | "current"
  | "paused"
  | "removed"
  | "never-synced";

export type HealthComponentKey = "triage" | "response" | "review" | "backlog";

export interface HealthComponentDto {
  key: HealthComponentKey;
  label: string;
  score: number | null;
  weight: number;
  weightBasisPoints: number;
  definition: string;
  available: boolean;
}

export interface HealthEvidenceDto {
  openIssues: number;
  closedIssuesInPeriod: number;
  staleOpenIssues: number;
  unassignedOpenIssues: number;
  openPullRequests: number;
  draftPullRequests: number;
  staleOpenPullRequests: number;
  avgIssueFirstResponseSeconds: number | null;
  avgPullRequestFirstReviewSeconds: number | null;
  avgPullRequestMergeCycleSeconds: number | null;
  activeContributors30d: number;
}

export interface HealthAssessmentDto {
  score: number;
  label: HealthLabel;
  components: HealthComponentDto[];
  /** Sum of score × weight for sampled components, e.g. 47.40. */
  weighted: number;
  /** Percentage of nominal weight that had a usable sample (0–100). */
  confidence: number;
  evidence: HealthEvidenceDto;
  snapshotDate: string;
  calculatedAt: string;
}

export interface HealthHistoryPointDto {
  date: string;
  label: string;
  score: number;
  labelText: HealthLabel;
  confidence: number;
}

export type HealthWarningCode =
  | "NO_SNAPSHOT"
  | "STALE_SNAPSHOT"
  | "PARTIAL_SIGNALS"
  | "EMPTY_REPOSITORY"
  | "REPOSITORY_PAUSED"
  | "REPOSITORY_REMOVED"
  | "NEVER_SYNCED"
  | "REPOSITORY_METADATA_STALE";

export interface HealthWarningDto {
  code: HealthWarningCode;
  message: string;
}

export interface HealthDataQualityDto {
  latestSnapshotDate: string | null;
  snapshotAgeDays: number | null;
  staleAfterDays: number;
  isStale: boolean;
  confidence: number;
  missingSignals: HealthComponentKey[];
}

export interface HealthRepositoryRefDto {
  id: string;
  name: string;
  fullName: string;
  state: RepositoryState;
  availability: string;
  isActive: boolean;
  lastSuccessfulSyncAt: string | null;
}

export interface HealthMetadataDto {
  version: string;
  weights: { key: HealthComponentKey; weight: number; weightBasisPoints: number }[];
  targets: {
    firstResponseSeconds: number;
    firstReviewSeconds: number;
    staleSnapshotAfterDays: number;
  };
  thresholds: { label: HealthLabel; minimumScore: number }[];
  definitions: Record<HealthComponentKey, string>;
  limitations: string[];
}

export interface RepositoryHealthDto {
  repository: HealthRepositoryRefDto;
  window: "30d" | "90d" | "all";
  generatedAt: string;
  status: HealthStatus;
  latest: HealthAssessmentDto | null;
  history: HealthHistoryPointDto[];
  dataQuality: HealthDataQualityDto;
  warnings: HealthWarningDto[];
  metadata: HealthMetadataDto;
}

export interface WorkspaceHealthRepositoryDto {
  repository: HealthRepositoryRefDto;
  status: HealthStatus;
  score: number | null;
  label: HealthLabel | null;
  confidence: number;
  openIssues: number;
  openPullRequests: number;
  staleOpenIssues: number;
  warnings: HealthWarningCode[];
}

export interface WorkspaceHealthSummaryDto {
  totalRepositories: number;
  scoredRepositories: number;
  emptyRepositories: number;
  staleRepositories: number;
  partialRepositories: number;
  medianScore: number | null;
  meanScore: number | null;
  openIssues: number;
  openPullRequests: number;
  labelCounts: Record<HealthLabel, number>;
}

export interface WorkspaceHealthDto {
  organizationId: string;
  generatedAt: string;
  status: "ready" | "partial" | "empty";
  repositories: WorkspaceHealthRepositoryDto[];
  summary: WorkspaceHealthSummaryDto;
  metadata: HealthMetadataDto;
}

export type AttentionSeverity = "now" | "soon" | "watch";
export type AttentionKind = "issue" | "pull";
export type AttentionReasonCode =
  | "security_label"
  | "unassigned"
  | "stale_activity"
  | "waiting_review"
  | "stale_draft";

export interface AttentionReasonDto {
  code: AttentionReasonCode;
  message: string;
  observedDays: number;
  thresholdDays: number;
}

export interface AttentionRepositoryRefDto {
  id: string;
  name: string;
  fullName: string;
}

export interface AttentionItemDto {
  id: string;
  kind: AttentionKind;
  number: number;
  title: string;
  htmlUrl: string;
  repository: AttentionRepositoryRefDto;
  ageDays: number;
  severity: AttentionSeverity;
  reason: AttentionReasonDto;
  /** Every rule that matched; the primary reason is the strongest one. */
  matchedRules: AttentionReasonCode[];
  assignee: string | null;
  label: string | null;
}

export interface AttentionRuleDto {
  code: AttentionReasonCode;
  severity: AttentionSeverity;
  thresholdDays: number;
  appliesTo: AttentionKind;
  description: string;
}

export interface AttentionSummaryDto {
  total: number;
  returned: number;
  now: number;
  soon: number;
  watch: number;
  issues: number;
  pulls: number;
  repositories: number;
}

export interface AttentionScanDto {
  repositoriesScanned: number;
  issuesScanned: number;
  pullsScanned: number;
  truncated: boolean;
}

export interface RepositoryAttentionDto {
  repository: AttentionRepositoryRefDto;
  generatedAt: string;
  items: AttentionItemDto[];
  summary: AttentionSummaryDto;
  scan: AttentionScanDto;
  rules: AttentionRuleDto[];
}

export interface WorkspaceAttentionDto {
  organizationId: string;
  generatedAt: string;
  items: AttentionItemDto[];
  summary: AttentionSummaryDto;
  scan: AttentionScanDto;
  rules: AttentionRuleDto[];
}

export interface IntelligenceMetadataDto {
  health: HealthMetadataDto;
  attention: { version: string; rules: AttentionRuleDto[]; ordering: string[] };
}
