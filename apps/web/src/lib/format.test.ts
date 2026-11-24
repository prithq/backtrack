import assert from "node:assert/strict";
import test from "node:test";

import { formatRelativeTime } from "./dates";
import { formatDuration } from "./format";

test("durations are formatted at hour and day boundaries", () => {
  assert.equal(formatDuration(30), "30s");
  assert.equal(formatDuration(90), "2m");
  assert.equal(formatDuration(3_600), "1h 0m");
  assert.equal(formatDuration(90_000), "1d 1h");
});

test("relative time never returns a negative age", () => {
  const now = new Date("2026-11-23T12:00:00.000Z").getTime();
  assert.equal(formatRelativeTime("2026-11-23T11:00:00.000Z", now), "1 hour ago");
  assert.equal(formatRelativeTime("2026-11-26T12:00:00.000Z", now), "just now");
  assert.equal(formatRelativeTime(null, now), "Never");
});
