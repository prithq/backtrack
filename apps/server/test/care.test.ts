import test from "node:test";
import assert from "node:assert/strict";
import type { CareFinding } from "@backtrack/shared";
import { planCare } from "../src/inbox/care.js";

function fact(number: number, ageDays: number, severity: CareFinding["severity"]): CareFinding {
  return {
    version: "care/v1",
    organizationId: "tenant",
    repository: { id: "a", fullName: "example/a" },
    id: String(number),
    kind: "issue",
    number,
    title: "Example",
    revision: "1",
    updatedAt: "2026-01-01",
    openedAt: new Date(Date.UTC(2026, 1, 1 - ageDays)).toISOString(),
    ageDays,
    severity,
    reasons: ["unassigned"],
    finding: "unassigned",
    observation: "No assignee",
    next: "Find an owner",
    syncAt: null,
    reviewSyncAt: null,
    requested: 0
  };
}

test("care/v1 preserves urgency, deterministic ties and distinct conversations across rotations", (t) => {
  const facts = [
    fact(4, 14, "soon"),
    fact(3, 14, "soon"),
    fact(1, 31, "now"),
    fact(2, 30, "now"),
    fact(5, 15, "soon"),
    fact(6, 14, "soon"),
    fact(7, 8, "soon"),
    { ...fact(8, 90, "watch"), repository: { id: "b", fullName: "example/b" } }
  ];
  const orderings = [facts, [...facts].reverse()].flatMap((rows) =>
    rows.map((_, i) => [...rows.slice(i), ...rows.slice(0, i), facts[0]])
  );
  for (const rows of orderings) {
    const { selected, summary } = planCare(rows);
    assert.deepEqual(
      selected.map((i) => i.number),
      [1, 2, 5, 3, 4]
    );
    assert.equal(summary.outstanding, 8);
    assert.equal(summary.selectedProjects, 1);
    assert.equal(summary.oldest?.number, 8);
    assert.deepEqual(summary.bands, [1, 4, 3]);
  }
  t.diagnostic(orderings.length + " equivalent orderings");
});
test("empty plans have no synthetic filler or oldest finding", () => {
  const plan = planCare([]);
  assert.equal(plan.selected.length, 0);
  assert.equal(plan.summary.oldest, undefined);
});
