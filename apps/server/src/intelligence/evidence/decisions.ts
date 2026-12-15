import type {
  FindingDecisionInput
} from "./quality.js";
import type {
  RelationshipDecisionInput
} from "./relationships.js";
import type {
  StalenessDecisionInput
} from "./staleness.js";
import type { StalenessState } from "./types.js";

export interface DecisionRow {
  id: string;
  issueId: string;
  relatedIssueId: string | null;
  kind: "FINDING" | "RELATIONSHIP" | "STALENESS";
  key: string;
  value: string;
  note: string | null;
  evidenceSignature: string;
  createdAt: Date;
  actorUserId: string;
  actorName: string | null;
}

const latest = (rows: DecisionRow[]): DecisionRow[] => {
  const latestByKey = new Map<string, DecisionRow>();
  for (const row of [...rows].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
  )) {
    latestByKey.set(`${row.kind}:${row.key}`, row);
  }
  return [...latestByKey.values()];
};

export const findingDecisions = (rows: DecisionRow[]): FindingDecisionInput[] =>
  latest(rows)
    .filter((row) => row.kind === "FINDING")
    .map((row) => ({
      key: row.key,
      value:
        row.value === "NOT_APPLICABLE"
          ? "NOT_APPLICABLE"
          : "DISMISSED",
      evidenceSignature: row.evidenceSignature,
      note: row.note,
      createdAt: row.createdAt,
      actorName: row.actorName
    }));

export const relationshipDecisions = (
  rows: DecisionRow[]
): RelationshipDecisionInput[] =>
  latest(rows)
    .filter((row) => row.kind === "RELATIONSHIP")
    .map((row) => ({
      key: row.key,
      value:
        row.value === "CONFIRMED_DUPLICATE"
          ? "CONFIRMED_DUPLICATE"
          : row.value === "RELATED"
            ? "RELATED"
            : row.value === "NOT_APPLICABLE"
              ? "NOT_APPLICABLE"
              : "DISMISSED",
      evidenceSignature: row.evidenceSignature,
      note: row.note,
      createdAt: row.createdAt
    }));

const STALENESS_VALUES = new Set<string>([
  "EXEMPT",
  "BLOCKED",
  "WAITING_FOR_MAINTAINER",
  "WAITING_FOR_CONTRIBUTOR",
  "WAITING_FOR_REVIEW",
  "AWAITING_INFORMATION",
  "UNKNOWN",
  "AUTO"
]);

const STALENESS_TO_STATE: Record<string, StalenessState | "AUTO"> = {
  EXEMPT: "exempt",
  BLOCKED: "blocked",
  WAITING_FOR_MAINTAINER: "waiting_for_maintainer",
  WAITING_FOR_CONTRIBUTOR: "waiting_for_contributor",
  WAITING_FOR_REVIEW: "waiting_for_review",
  AWAITING_INFORMATION: "awaiting_information",
  UNKNOWN: "unknown",
  AUTO: "AUTO"
};

export const stalenessDecisions = (
  rows: DecisionRow[]
): StalenessDecisionInput[] =>
  latest(rows)
    .filter((row) => row.kind === "STALENESS" && STALENESS_VALUES.has(row.value))
    .map((row) => ({
      value: STALENESS_TO_STATE[row.value] ?? "AUTO",
      note: row.note,
      actor: { id: row.actorUserId, name: row.actorName },
      createdAt: row.createdAt
    }));

export const decisionSummary = (rows: DecisionRow[]) => {
  const current = latest(rows);
  return {
    total: rows.length,
    current: current.length,
    dismissedFindings: current.filter(
      (row) =>
        row.kind === "FINDING" &&
        (row.value === "DISMISSED" || row.value === "NOT_APPLICABLE")
    ).length,
    confirmedRelationships: current.filter(
      (row) =>
        row.kind === "RELATIONSHIP" &&
        (row.value === "CONFIRMED_DUPLICATE" || row.value === "RELATED")
    ).length,
    stalenessOverride:
      current.find((row) => row.kind === "STALENESS" && row.value !== "AUTO") ?? null
  };
};
