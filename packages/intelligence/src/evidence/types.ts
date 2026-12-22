/**
 * Evidence-based maintenance intelligence contracts.
 *
 * These are read-model DTOs, not Prisma rows. Every finding carries the
 * evidence that produced it, an explicit certainty class, and no numeric
 * probability that could be mistaken for fact. All analysis is deterministic
 * over persisted GitHub rows; no model or external service is involved.
 */

export type IntelligenceConfidence = "high" | "moderate" | "low";
export type IntelligenceCertainty = "observed" | "deterministic" | "inference";
export type IntelligenceEvidenceSource =
  | "issue"
  | "pull_request"
  | "comment"
  | "review"
  | "repository"
  | "derived"
  | "decision";

export interface IntelligenceEvidenceDto {
  label: string;
  detail: string;
  source: IntelligenceEvidenceSource;
}

export type IssueType =
  | "bug"
  | "enhancement"
  | "documentation"
  | "question"
  | "security"
  | "unknown";

export type QualityStatus =
  | "ready_for_review"
  | "missing_context"
  | "needs_clarification"
  | "insufficient_information"
  | "unknown";

export type FindingFeedbackStatus =
  | "open"
  | "dismissed"
  | "not_applicable";

export interface QualityFindingDto {
  /** Stable rule code, used as the decision key. */
  code: string;
  title: string;
  summary: string;
  whyItMatters: string;
  suggestedAction: string;
  evidence: IntelligenceEvidenceDto[];
  confidence: IntelligenceConfidence;
  certainty: IntelligenceCertainty;
  status: FindingFeedbackStatus;
  /** True when a previous dismissal no longer matches the evidence. */
  reconsidered: boolean;
  evidenceSignature: string;
  canFeedback: boolean;
}

export interface QualityAssessmentDto {
  status: QualityStatus;
  summary: string;
  issueType: IssueType;
  isDraft: boolean;
  typeEvidence: IntelligenceEvidenceDto[];
  findings: QualityFindingDto[];
  dismissedCount: number;
  limitations: string[];
}

export type RelationshipType =
  | "potential_duplicate"
  | "same_underlying_bug"
  | "related"
  | "possible_resolution"
  | "follow_up";

export type RelationshipStatus =
  | "suggested"
  | "confirmed_duplicate"
  | "related"
  | "dismissed";

export interface RelationshipCandidateRefDto {
  id: string;
  kind: "issue" | "pull";
  number: number;
  title: string;
  state: string;
  htmlUrl: string;
  repository: { id: string; name: string; fullName: string };
}

export interface RelationshipDto {
  /** Stable key: relationship:<candidate issue id>. */
  key: string;
  type: RelationshipType;
  candidate: RelationshipCandidateRefDto;
  summary: string;
  evidence: IntelligenceEvidenceDto[];
  confidence: IntelligenceConfidence;
  certainty: IntelligenceCertainty;
  status: RelationshipStatus;
  reconsidered: boolean;
  evidenceSignature: string;
  canFeedback: boolean;
}

export type StalenessState =
  | "waiting_for_maintainer"
  | "waiting_for_contributor"
  | "waiting_for_review"
  | "blocked"
  | "awaiting_information"
  | "potentially_abandoned"
  | "recently_active"
  | "exempt"
  | "resolved"
  | "unknown";

export interface StalenessEventDto {
  at: string;
  actorLogin: string | null;
  kind: "created" | "comment" | "review" | "review_comment";
  summary: string;
}

export interface StalenessOverrideDto {
  value: StalenessState | "auto";
  note: string | null;
  actor: { id: string; name: string | null } | null;
  updatedAt: string;
}

export interface StalenessAssessmentDto {
  state: StalenessState;
  label: string;
  summary: string;
  confidence: IntelligenceConfidence;
  certainty: IntelligenceCertainty;
  waitingSinceDays: number | null;
  lastEvent: StalenessEventDto | null;
  lastResponse: StalenessEventDto | null;
  exemption: { code: string; label: string; reason: string } | null;
  evidence: IntelligenceEvidenceDto[];
  override: StalenessOverrideDto | null;
  canOverride: boolean;
}

export interface ContributorContextDto {
  author: { login: string; accountType: string } | null;
  isFirstTimeContributor: boolean | null;
  priorContributions: number | null;
  firstResponseDays: number | null;
  awaitingFirstResponse: boolean | null;
  evidence: IntelligenceEvidenceDto[];
  limitations: string[];
}

export interface ReviewContextDto {
  requestedReviewers: string[];
  reviewState:
    | "none"
    | "pending"
    | "approved"
    | "changes_requested"
    | "commented"
    | "mixed";
  reviewsCount: number;
  firstReviewDays: number | null;
  evidence: IntelligenceEvidenceDto[];
}

export interface ItemIntelligenceDto {
  version: "maintenance-intelligence/v1";
  generatedAt: string;
  organizationId: string;
  item: {
    id: string;
    kind: "issue" | "pull";
    number: number;
    title: string;
    htmlUrl: string;
    state: string;
    repository: { id: string; name: string; fullName: string };
  };
  quality: QualityAssessmentDto;
  relationships: RelationshipDto[];
  staleness: StalenessAssessmentDto;
  contributor: ContributorContextDto;
  review: ReviewContextDto;
  limitations: string[];
}

export type InboxSignalKind =
  | "needs_context"
  | "first_contribution"
  | "waiting_for_maintainer"
  | "waiting_for_contributor"
  | "waiting_for_review"
  | "awaiting_information"
  | "blocked"
  | "exempt";

export interface InboxSignalDto {
  kind: InboxSignalKind;
  label: string;
  confidence: IntelligenceConfidence;
}

export type WorkspaceInsightType =
  | "first_response"
  | "review_bottleneck"
  | "waiting_review"
  | "missing_context"
  | "unanswered_feedback";

export interface WorkspaceInsightExampleDto {
  id: string;
  kind: "issue" | "pull";
  number: number;
  title: string;
  repository: string;
  htmlUrl: string;
}

export interface WorkspaceInsightDto {
  type: WorkspaceInsightType;
  title: string;
  summary: string;
  recommendation: string;
  evidence: IntelligenceEvidenceDto[];
  confidence: IntelligenceConfidence;
  certainty: IntelligenceCertainty;
  count: number;
  examples: WorkspaceInsightExampleDto[];
}

export interface WorkspaceInsightsDto {
  version: "maintenance-insights/v1";
  generatedAt: string;
  organizationId: string;
  repositoryId: string | null;
  insights: WorkspaceInsightDto[];
  scanned: {
    openIssues: number;
    openPullRequests: number;
    truncated: boolean;
  };
  limitations: string[];
}

/** Source shapes used by the pure analyzers. */
export interface EvidenceEvent {
  at: Date;
  actorId: string | null;
  actorLogin: string | null;
  kind: "created" | "comment" | "review" | "review_comment";
  summary: string;
  reviewState?: string | null;
  body?: string | null;
}

export interface EvidenceResource {
  id: string;
  kind: "issue" | "pull";
  number: number;
  title: string;
  body: string | null;
  state: string;
  draft: boolean;
  htmlUrl: string;
  repository: { id: string; name: string; fullName: string };
  author: { id: string; login: string; accountType: string } | null;
  labels: string[];
  assignees: string[];
  createdAt: Date;
  updatedAt: Date;
  commentsCount: number;
  requestedReviewers: string[];
  events: EvidenceEvent[];
  reviews: {
    state: string;
    submittedAt: Date | null;
    authorId: string | null;
    authorLogin: string | null;
    body: string | null;
  }[];
}
