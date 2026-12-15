import type { AttentionReasonDto, AttentionSeverity } from "@backtrack/shared";

import type { ActionCapabilitiesDto, LocalTargetState } from "../actions/policy.js";
import type { InboxSignalDto } from "../intelligence/evidence/types.js";

export type { InboxSignalDto } from "../intelligence/evidence/types.js";

export type InboxSection = "needs_attention" | "up_next" | "watch";
export type InboxWorkflowState = "active" | "deferred" | "dismissed";
export type InboxItemKind = "issue" | "pull";

export interface InboxReasonDto extends AttentionReasonDto {
  severity: AttentionSeverity;
}

export interface InboxRepositoryRefDto {
  id: string;
  name: string;
  fullName: string;
  availability: string;
  isActive: boolean;
  isArchived: boolean;
  installationStatus: string;
}

export interface InboxItemDto {
  /** Stable conversation identity: the local Issue id, shared by a PR. */
  id: string;
  kind: InboxItemKind;
  number: number;
  title: string;
  htmlUrl: string;
  repository: InboxRepositoryRefDto;
  section: InboxSection;
  severity: AttentionSeverity;
  reason: AttentionReasonDto;
  /** Every rule that matched, strongest first. Kept for progressive detail. */
  reasons: InboxReasonDto[];
  ageDays: number;
  assignee: string | null;
  assignees: string[];
  labels: string[];
  state: LocalTargetState;
  remoteUpdatedAt: string;
  suggestedAction: {
    code: string;
    label: string;
    href: string | null;
  };
  /** At most two quiet evidence-backed contextual signals. */
  signals: InboxSignalDto[];
  workflow: {
    state: InboxWorkflowState;
    deferUntil: string | null;
    dismissedReason: string | null;
    updatedAt: string | null;
  };
}

export interface InboxSummaryDto {
  totalActive: number;
  needsAttention: number;
  upNext: number;
  watch: number;
  deferred: number;
  dismissed: number;
}

export interface InboxRepositoryOptionDto {
  id: string;
  name: string;
  fullName: string;
  isActive: boolean;
  availability: string;
}

export interface InboxPageDto {
  organizationId: string;
  generatedAt: string;
  items: InboxItemDto[];
  nextCursor: string | null;
  summary: InboxSummaryDto;
  summaryComplete: boolean;
  capabilities: Record<string, ActionCapabilitiesDto>;
  repositories: InboxRepositoryOptionDto[];
  scan: {
    repositoriesScanned: number;
    issuesScanned: number;
    pullsScanned: number;
    truncated: boolean;
  };
  metadata: {
    version: "maintenance-inbox/v1";
    ordering: string[];
    limitations: string[];
  };
}

export interface InboxSessionDto {
  since: string;
  itemsReviewed: number;
  actionsCompleted: number;
  actionsPending: number;
  actionsFailed: number;
  itemsDeferred: number;
  itemsDismissed: number;
}
