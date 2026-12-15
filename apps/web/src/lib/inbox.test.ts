import assert from "node:assert/strict";
import test from "node:test";

import type { InboxItem, InboxSummary } from "./api/types";
import {
  formatInboxAge,
  formatSessionDuration,
  groupInboxItems,
  inboxHref,
  viewLabel,
  withWorkflowState
} from "./inbox";

const item = (overrides: Partial<InboxItem> = {}): InboxItem => ({
  id: "issue-1",
  kind: "issue",
  number: 1,
  title: "An issue",
  htmlUrl: "https://github.com/peerflow/core/issues/1",
  repository: {
    id: "repo-1",
    name: "core",
    fullName: "peerflow/core",
    availability: "AVAILABLE",
    isActive: true,
    isArchived: false,
    installationStatus: "ACTIVE"
  },
  section: "needs_attention",
  severity: "now",
  reason: {
    code: "unassigned",
    message: "Unassigned for 30 days",
    observedDays: 30,
    thresholdDays: 30
  },
  reasons: [],
  ageDays: 30,
  assignee: null,
  assignees: [],
  labels: [],
  state: "open",
  remoteUpdatedAt: "2026-11-14T12:00:00.000Z",
  suggestedAction: { code: "find_owner", label: "Find an owner", href: null },
  signals: [],
  workflow: {
    state: "active",
    deferUntil: null,
    dismissedReason: null,
    updatedAt: null
  },
  ...overrides
});

const summary: InboxSummary = {
  totalActive: 3,
  needsAttention: 1,
  upNext: 1,
  watch: 1,
  deferred: 1,
  dismissed: 0
};

test("personal decisions move summary counts exactly once", () => {
  const deferred = withWorkflowState(summary, item(), "deferred");
  assert.deepEqual(deferred, {
    totalActive: 2,
    needsAttention: 0,
    upNext: 1,
    watch: 1,
    deferred: 2,
    dismissed: 0
  });

  const dismissed = withWorkflowState(summary, item({ severity: "watch" }), "dismissed");
  assert.equal(dismissed.totalActive, 2);
  assert.equal(dismissed.watch, 0);
  assert.equal(dismissed.dismissed, 1);

  assert.deepEqual(withWorkflowState(summary, item(), "active"), summary);
});

test("groups only non-empty sections in reading order", () => {
  const groups = groupInboxItems([
    item({ id: "watch", section: "watch", severity: "watch" }),
    item({ id: "now", section: "needs_attention", severity: "now" }),
    item({ id: "next", section: "up_next", severity: "soon" })
  ]);

  assert.deepEqual(
    groups.map((group) => [group.key, group.items.length]),
    [
      ["needs_attention", 1],
      ["up_next", 1],
      ["watch", 1]
    ]
  );

  assert.deepEqual(
    groupInboxItems([item({ section: "watch" })]).map((group) => group.key),
    ["watch"]
  );
});

test("builds readable filter URLs and preserves the current view", () => {
  assert.equal(
    inboxHref("peerflow", {
      state: "active",
      kind: "pull",
      severity: "now",
      repositoryId: "repo-1"
    }),
    "/peerflow/inbox?kind=pull&severity=now&repositoryId=repo-1"
  );

  assert.equal(
    inboxHref("peerflow", { state: "deferred" }),
    "/peerflow/inbox?state=deferred"
  );

  assert.equal(
    inboxHref("peerflow", { state: "dismissed", item: "issue-1" }),
    "/peerflow/inbox?state=dismissed&item=issue-1"
  );
});

test("formats age and session duration without false precision", () => {
  assert.equal(formatInboxAge(0), "today");
  assert.equal(formatInboxAge(1), "1 day open");
  assert.equal(formatInboxAge(20), "20 days open");
  assert.equal(
    formatSessionDuration("2026-12-14T12:00:00.000Z", new Date("2026-12-14T12:14:00.000Z").getTime()),
    "14 min"
  );
  assert.equal(viewLabel("active"), "Active");
  assert.equal(viewLabel("deferred"), "Deferred");
  assert.equal(viewLabel("dismissed"), "Dismissed");
});
