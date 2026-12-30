import type { AttentionSeverity, AttentionReasonCode } from "./attention.js";

export type CareFinding = {
  version: "care/v1";
  organizationId: string;
  repository: { id: string; fullName: string };
  id: string;
  kind: "issue" | "pull";
  number: number;
  title: string;
  revision: string;
  updatedAt: string;
  openedAt: string;
  ageDays: number;
  severity: AttentionSeverity;
  reasons: AttentionReasonCode[];
  finding: "requested-review" | "unassigned" | "security" | "inactive" | "draft";
  observation: string;
  next: string;
  syncAt: string | null;
  reviewSyncAt: string | null;
  requested: number;
};

export type FocusStatus = "active" | "completed" | "finished" | "abandoned";
export type Disposition = "reviewed" | "skipped" | "deferred" | "unavailable";
export type FocusSessionView = {
  id: string;
  repositoryId: string | null;
  status: FocusStatus;
  targetMinutes: number;
  elapsed: number;
  total: number;
  done: Record<Disposition, number>;
  remaining: number;
  successes: number;
  current: {
    position: number;
    state: "current" | "changed" | "unavailable";
    evidence?: CareFinding;
    action?: "pending" | "uncertain" | "failed" | "succeeded";
  } | null;
};

export type FocusView = {
  version: "focus/v1";
  checkedAt: string;
  previous: string | null;
  projects: number;
  selected: number;
  selectedProjects: number;
  partial: boolean;
  truncated: boolean;
  hidden: number;
  outstanding: number;
  requested: number;
  unassigned: number;
  bands: [number, number, number];
  oldest?: CareFinding;
  oldestReview?: CareFinding;
  session: FocusSessionView | null;
};
