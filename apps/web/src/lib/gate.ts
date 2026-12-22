export const outcomes = [
  "Ready for triage",
  "Needs clarification",
  "Needs maintainer judgment",
  "Insufficient evidence"
];
export function readiness(rows: { assessment: { outcome: string } | null; feedback?: string }[]) {
  const counts = outcomes.map((label) => ({
    label,
    count: rows.filter((r) => r.assessment?.outcome === label).length
  }));
  return {
    counts,
    covered: rows.filter((r) => r.assessment).length,
    attention: rows.filter((r) => !r.feedback && r.assessment?.outcome === "Needs maintainer judgment")
      .length
  };
}

const relationshipLabels: Record<string, string> = {
  pending: "comparison pending",
  stale: "outdated comparison excluded",
  similarity: "similarity candidate, classification incomplete",
  distinct: "assessed as distinct",
  insufficient: "insufficient comparison evidence",
  duplicate: "potential duplicate",
  related: "potentially related"
};

export function relationshipSummary(
  coverage: "embedded" | "stale" | "unavailable",
  pairs: { other: number; outcome: string; feedback?: string }[]
) {
  if (coverage === "stale") return "Outdated relationship evidence excluded.";
  if (coverage !== "embedded") return "Relationship evidence unavailable for this contribution.";
  if (!pairs.length) return "Embedding available. No current comparison evidence for this contribution.";
  return (
    "Selected pairs only · " +
    pairs
      .map(({ other, outcome, feedback }) => {
        const label =
          feedback === "reject"
            ? "suggestion rejected"
            : feedback === "dismiss"
              ? "suggestion dismissed"
              : (relationshipLabels[outcome] ?? "comparison unavailable") +
                (feedback === "confirm" ? " (confirmed)" : "");
        return "#" + other + " · " + label;
      })
      .join(", ")
  );
}
