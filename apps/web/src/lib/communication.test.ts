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

import { draftView } from "./communication";

test("failed and pending reads retain edits but suspend copying until verified", () => {
  const generated = { identity: "a", text: "Generated" };
  const edit = { identity: "a", text: "Edited" };
  for (const verified of [true, false, false, true]) {
    assert.deepEqual(draftView(edit, generated, verified), {
      text: "Edited", changed: false, canCopy: verified
    });
  }
  assert.equal(generated.text, "Generated");
});

test("incompatible drafts remain hidden until explicit discard", () => {
  const edit = { identity: "a", text: "Edited" };
  const fresh = { identity: "b", text: "Replacement" };
  for (const result of [undefined, fresh]) {
    assert.deepEqual(draftView(edit, result, true), {
      text: undefined, changed: true, canCopy: false
    });
  }
  assert.equal(draftView(undefined, fresh, true).text, fresh.text);
});
