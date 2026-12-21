import test from "node:test";
import assert from "node:assert/strict";
import { readiness } from "./gate";
test("Today excludes pending, reviewed and ordinary clarification samples", () => {
  const judgment = { assessment: { outcome: "Needs maintainer judgment" } };
  const result = readiness([
    judgment,
    { ...judgment, feedback: "dismiss" },
    { assessment: null },
    { assessment: { outcome: "Needs clarification" } }
  ]);
  assert.equal(result.attention, 1);
  assert.equal(result.covered, 3);
  assert.deepEqual(
    result.counts.map((c) => c.count),
    [0, 1, 2, 0]
  );
});

import { relationshipSummary } from "./gate";
test("F5 absence and stale evidence never imply a negative comparison", () => {
  assert.match(relationshipSummary("unavailable", []), /unavailable/);
  assert.match(relationshipSummary("stale", []), /Outdated/);
  assert.match(relationshipSummary("embedded", []), /No current comparison evidence/);
});
test("F5 selected pair status and reviews describe only the specific comparison", () => {
  const read = (outcome: string, feedback?: string) =>
    relationshipSummary("embedded", [{ other: 2, outcome, feedback }]);
  assert.match(read("pending"), /pending/);
  assert.match(read("distinct"), /#2 · assessed as distinct/);
  assert.match(read("duplicate"), /potential duplicate/);
  assert.match(read("related", "confirm"), /confirmed/);
  for (const action of ["reject", "dismiss"])
    assert.doesNotMatch(read("duplicate", action), /potential duplicate/);
});
