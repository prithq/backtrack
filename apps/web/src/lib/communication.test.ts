import test from "node:test";
import assert from "node:assert/strict";
import { replyLabels, writingStatus } from "./communication";
test("communication distinguishes stale, unknown execution, validation and budget states", () => {
  const statuses = [
    "pending",
    "running",
    "stale",
    "invalid",
    "uncertain",
    "budget",
    "consent",
    "unavailable",
    "disabled",
    "empty",
    "abstained",
    "complete"
  ];
  assert.equal(new Set(statuses.map(writingStatus)).size, statuses.length);
  assert.match(writingStatus("stale"), /hidden/);
  assert.match(writingStatus("uncertain"), /No automatic retry/);
  assert.equal(Object.keys(replyLabels).length, 7);
});
