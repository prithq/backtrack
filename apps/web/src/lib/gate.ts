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
