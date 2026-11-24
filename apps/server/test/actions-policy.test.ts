import assert from "node:assert/strict";
import test from "node:test";

import {
  actionTargetType,
  actionsForPermissions,
  reversalFor
} from "@backtrack/github";

import {
  ACTION_LABELS,
  ACTION_TO_DB,
  DB_TO_ACTION,
  describeExpectedResult,
  validateAction,
  type ActionRequestPayload
} from "../src/actions/policy.js";

const base = (overrides: Partial<ActionRequestPayload> = {}): ActionRequestPayload => ({
  action: "issue.close",
  targetType: "issue",
  number: 1,
  ...overrides
});

test("every supported action has a stable DB mapping and label", () => {
  for (const [code, db] of Object.entries(ACTION_TO_DB)) {
    assert.equal(DB_TO_ACTION[db], code);
    assert.ok(ACTION_LABELS[code as keyof typeof ACTION_LABELS]);
  }
});

test("action classes and reversals are explicit", () => {
  assert.equal(actionTargetType("issue.close"), "issue");
  assert.equal(actionTargetType("pull.close"), "pull_request");
  assert.equal(reversalFor("issue.close"), "issue.reopen");
  assert.equal(reversalFor("pull.reopen"), "pull.close");
  assert.equal(reversalFor("issue.add_label"), "issue.remove_label");
  assert.equal(reversalFor("issue.unassign"), "issue.assign");
});

test("capabilities are unavailable without issues:write", () => {
  const readOnly = actionsForPermissions({ issues: "read" });
  assert.equal(readOnly.every((entry) => entry.available === false), true);

  const writable = actionsForPermissions({ issues: "write" });
  assert.equal(writable.every((entry) => entry.available === true), true);
});

test("target type must match the conversation", () => {
  assert.equal(
    validateAction({
      ...base({ targetType: "pull_request", action: "pull.close" }),
      currentState: "open",
      currentUpdatedAt: "2026-11-24T00:00:00.000Z",
      isPullRequest: false
    }),
    "TARGET_TYPE_MISMATCH"
  );

  assert.equal(
    validateAction({
      ...base({ targetType: "issue" }),
      currentState: "open",
      currentUpdatedAt: "2026-11-24T00:00:00.000Z",
      isPullRequest: true
    }),
    "TARGET_TYPE_MISMATCH"
  );
});

test("state guards reject impossible transitions", () => {
  const current = "2026-11-24T00:00:00.000Z";
  assert.equal(
    validateAction({
      ...base(),
      currentState: "closed",
      currentUpdatedAt: current,
      isPullRequest: false
    }),
    "INVALID_STATE"
  );

  assert.equal(
    validateAction({
      ...base({ action: "issue.reopen" }),
      currentState: "open",
      currentUpdatedAt: current,
      isPullRequest: false
    }),
    "INVALID_STATE"
  );

  assert.equal(
    validateAction({
      ...base({ action: "pull.reopen", targetType: "pull_request" }),
      currentState: "merged",
      currentUpdatedAt: current,
      isPullRequest: true
    }),
    "INVALID_STATE"
  );
});

test("stale expected state or update timestamp is rejected", () => {
  const current = "2026-11-24T00:00:00.000Z";

  assert.equal(
    validateAction({
      ...base({ expectedUpdatedAt: "2026-11-23T23:00:00.000Z" }),
      currentState: "open",
      currentUpdatedAt: current,
      isPullRequest: false
    }),
    "STALE_STATE"
  );

  assert.equal(
    validateAction({
      ...base({ expectedState: "closed" }),
      currentState: "open",
      currentUpdatedAt: current,
      isPullRequest: false
    }),
    "STALE_STATE"
  );
});

test("payload requirements are enforced for assign and label actions", () => {
  const current = "2026-11-24T00:00:00.000Z";

  assert.equal(
    validateAction({
      ...base({ action: "issue.assign" }),
      currentState: "open",
      currentUpdatedAt: current,
      isPullRequest: false
    }),
    "MISSING_PAYLOAD"
  );

  assert.equal(
    validateAction({
      ...base({ action: "issue.add_label" }),
      currentState: "open",
      currentUpdatedAt: current,
      isPullRequest: false
    }),
    "MISSING_PAYLOAD"
  );
});

test("expected result copy is factual and names the target payload", () => {
  assert.match(describeExpectedResult("issue.close", {}), /open to closed/);
  assert.match(
    describeExpectedResult("issue.assign", { login: "mira" }),
    /mira is assigned/
  );
  assert.match(
    describeExpectedResult("issue.remove_label", { label: "docs" }),
    /"docs" is removed/
  );
});
