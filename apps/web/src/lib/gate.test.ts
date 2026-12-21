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
