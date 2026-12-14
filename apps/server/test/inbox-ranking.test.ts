import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyWorkflow,
  compareInboxItems,
  decodeInboxCursor,
  encodeInboxCursor,
  sectionForSeverity,
  summarizeInbox,
  workflowMatches,
  type WorkflowRow
} from "../src/inbox/ranking.js";
import type { InboxItemDto } from "../src/inbox/types.js";

const now = new Date("2026-12-14T12:00:00.000Z");

const item = (overrides: Partial<InboxItemDto> = {}): InboxItemDto => ({
  id: "issue-1",
  kind: "issue",
  number: 42,
  title: "Reconnect WebSockets after sleep",
  htmlUrl: "https://github.com/peerflow/core/issues/42",
  repository: {
    id: "repo-1",
    name: "core",
    fullName: "peerflow/core",
    availability: "AVAILABLE",
    isActive: true,
    isArchived: false,
    installationStatus: "ACTIVE"
  },
  section: "up_next",
  severity: "soon",
  reason: {
    code: "unassigned",
    message: "Unassigned for 20 days",
    observedDays: 20,
    thresholdDays: 14
  },
  reasons: [
    {
      code: "unassigned",
      severity: "soon",
      message: "Unassigned for 20 days",
      observedDays: 20,
      thresholdDays: 14
    }
  ],
  ageDays: 20,
  assignee: null,
  assignees: [],
  labels: [],
  state: "open",
  remoteUpdatedAt: "2026-11-24T12:00:00.000Z",
  suggestedAction: {
    code: "find_owner",
    label: "Find an owner",
    href: "https://github.com/peerflow/core/issues/42"
  },
  workflow: {
    state: "active",
    deferUntil: null,
    dismissedReason: null,
    updatedAt: null
  },
  ...overrides
});

const row = (overrides: Partial<WorkflowRow>): WorkflowRow => ({
  issueId: "issue-1",
  state: "DEFERRED",
  deferUntil: new Date(now.getTime() + 86_400_000),
  dismissedReason: null,
  dismissedSeverity: null,
  dismissedReasonCode: null,
  updatedAt: now,
  ...overrides
});

describe("inbox ranking and personal workflow", () => {
  it("maps severity to the three reading sections", () => {
    assert.equal(sectionForSeverity("now"), "needs_attention");
    assert.equal(sectionForSeverity("soon"), "up_next");
    assert.equal(sectionForSeverity("watch"), "watch");
  });

  it("orders by severity, then oldest, then stable resource fields", () => {
    const ordered = [
      item({ id: "b", number: 2, severity: "soon", ageDays: 10 }),
      item({ id: "a", number: 1, severity: "now", ageDays: 4 }),
      item({ id: "c", number: 3, severity: "now", ageDays: 8 })
    ].sort(compareInboxItems);

    assert.deepEqual(
      ordered.map((entry) => entry.id),
      ["c", "a", "b"]
    );
  });

  it("keeps a personal deferral hidden until it expires", () => {
    const deferred = applyWorkflow(item(), row({}), now);
    assert.equal(deferred.workflow.state, "deferred");
    assert.match(deferred.workflow.deferUntil ?? "", /^2026-12-15/);
    assert.equal(workflowMatches(deferred, "active"), false);
    assert.equal(workflowMatches(deferred, "deferred"), true);

    const expired = applyWorkflow(
      item(),
      row({ deferUntil: new Date(now.getTime() - 60_000) }),
      now
    );
    assert.equal(expired.workflow.state, "active");
  });

  it("keeps a dismissal while the reading is unchanged", () => {
    const dismissed = applyWorkflow(
      item(),
      row({
        state: "DISMISSED",
        deferUntil: null,
        dismissedReason: "Handled elsewhere",
        dismissedSeverity: "soon",
        dismissedReasonCode: "unassigned"
      }),
      now
    );

    assert.equal(dismissed.workflow.state, "dismissed");
    assert.equal(dismissed.workflow.dismissedReason, "Handled elsewhere");
    assert.equal(workflowMatches(dismissed, "dismissed"), true);
  });

  it("reconsiders a dismissal when severity escalates", () => {
    const reconsidered = applyWorkflow(
      item({
        severity: "now",
        reason: {
          code: "unassigned",
          message: "Unassigned for 40 days",
          observedDays: 40,
          thresholdDays: 30
        }
      }),
      row({
        state: "DISMISSED",
        deferUntil: null,
        dismissedSeverity: "soon",
        dismissedReasonCode: "unassigned"
      }),
      now
    );

    assert.equal(reconsidered.workflow.state, "active");
  });

  it("reconsiders a dismissal when the primary reason changes", () => {
    const reconsidered = applyWorkflow(
      item({
        severity: "now",
        reason: {
          code: "security_label",
          message: "Security label, no decision",
          observedDays: 20,
          thresholdDays: 7
        }
      }),
      row({
        state: "DISMISSED",
        deferUntil: null,
        dismissedSeverity: "now",
        dismissedReasonCode: "unassigned"
      }),
      now
    );

    assert.equal(reconsidered.workflow.state, "active");
  });

  it("summarises active, deferred, and dismissed items without double counting", () => {
    const summary = summarizeInbox([
      item({ id: "1", severity: "now" }),
      item({ id: "2", severity: "soon" }),
      item({
        id: "3",
        severity: "watch",
        workflow: {
          state: "deferred",
          deferUntil: "2026-12-20T09:00:00.000Z",
          dismissedReason: null,
          updatedAt: now.toISOString()
        }
      }),
      item({
        id: "4",
        workflow: {
          state: "dismissed",
          deferUntil: null,
          dismissedReason: "Not actionable",
          updatedAt: now.toISOString()
        }
      })
    ]);

    assert.deepEqual(summary, {
      totalActive: 2,
      needsAttention: 1,
      upNext: 1,
      watch: 0,
      deferred: 1,
      dismissed: 1
    });
  });

  it("round-trips a cursor and rejects malformed input", () => {
    const encoded = encodeInboxCursor(item());
    assert.deepEqual(decodeInboxCursor(encoded), {
      severity: "soon",
      ageDays: 20,
      kind: "issue",
      fullName: "peerflow/core",
      number: 42,
      id: "issue-1"
    });

    assert.throws(() => decodeInboxCursor("not-a-cursor"), /Invalid inbox cursor/);
  });
});
