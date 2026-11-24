import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  NOTIFICATION_CATEGORIES,
  actionBatchDedupeKey,
  actionOutboxDedupeKey,
  attentionOutboxDedupeKey,
  githubOutboxDedupeKey,
  notificationDefaultEnabled,
  recipientDedupeKey,
  type AttentionItemDto
} from "@backtrack/shared";

import {
  actionLabelFor,
  buildActionNotification,
  summarizeActionBatch,
  type ActionNotificationRow
} from "../../worker/src/notifications/action-content.ts";
import { planAttentionTransitions } from "../../worker/src/notifications/attention.ts";
import { buildGithubActivityEvent } from "../../worker/src/notifications/github-activity.ts";

const actionRow: ActionNotificationRow = {
  id: "action_1",
  organizationId: "org_1",
  actorUserId: "user_1",
  repositoryId: "repo_1",
  action: "ISSUE_CLOSE",
  targetType: "ISSUE",
  targetIssueId: "issue_1",
  targetNumber: 12,
  targetTitle: "Close me",
  targetHtmlUrl: "https://github.com/acme/repo/issues/12",
  status: "SUCCEEDED",
  errorMessage: null,
  batchId: null,
  batchRequestedCount: null,
  batchSkippedCount: null,
  repository: { name: "repo", fullName: "acme/repo" }
};

const attentionItem = (
  overrides: Partial<AttentionItemDto> = {}
): AttentionItemDto => ({
  id: "issue_1",
  kind: "issue",
  number: 7,
  title: "Needs attention",
  htmlUrl: "https://github.com/acme/repo/issues/7",
  repository: { id: "repo_1", name: "repo", fullName: "acme/repo" },
  ageDays: 40,
  severity: "now",
  reason: {
    code: "unassigned",
    message: "Unassigned for 40 days",
    observedDays: 40,
    thresholdDays: 30
  },
  matchedRules: ["unassigned"],
  assignee: null,
  label: null,
  ...overrides
});

describe("notification contracts and pure workers", () => {
  it("uses documented category defaults", () => {
    assert.deepEqual(NOTIFICATION_CATEGORIES, [
      "action_completion",
      "github_activity",
      "maintenance_attention"
    ]);
    assert.equal(notificationDefaultEnabled("action_completion", false), true);
    assert.equal(notificationDefaultEnabled("github_activity", true), false);
    assert.equal(notificationDefaultEnabled("maintenance_attention", true), true);
    assert.equal(notificationDefaultEnabled("maintenance_attention", false), false);
  });

  it("builds stable and recipient-scoped dedupe keys", () => {
    assert.equal(actionOutboxDedupeKey("a1"), "notification:action:a1");
    assert.equal(
      actionBatchDedupeKey("b1"),
      "notification:action-batch:b1"
    );
    assert.equal(
      githubOutboxDedupeKey("d1", "issue_opened"),
      "notification:github:d1:issue_opened"
    );
    assert.equal(
      attentionOutboxDedupeKey("s1", "became_now", "123"),
      "notification:attention:s1:became_now:123"
    );
    assert.equal(recipientDedupeKey("event", "u1"), "event:user:u1");
    assert.notEqual(recipientDedupeKey("event", "u1"), recipientDedupeKey("event", "u2"));
  });

  it("labels supported actions and preserves unknown codes", () => {
    assert.equal(actionLabelFor("ISSUE_CLOSE"), "Close issue");
    assert.equal(actionLabelFor("PULL_REOPEN"), "Reopen pull request");
    assert.equal(actionLabelFor("SOMETHING_NEW"), "Maintenance action");
  });

  it("builds single success and failure notifications with target context", () => {
    const success = buildActionNotification(actionRow, null);
    assert.equal(success.type, "action.succeeded");
    assert.equal(success.title, "Close issue succeeded");
    assert.equal(success.actionId, "action_1");
    assert.equal(success.issueId, "issue_1");
    assert.equal(success.metadata?.outcome, "succeeded");

    const failure = buildActionNotification(
      {
        ...actionRow,
        status: "FAILED",
        errorMessage: "The repository is not available for writes."
      },
      null
    );
    assert.equal(failure.type, "action.failed");
    assert.match(failure.body, /not available for writes/);
  });

  it("summarizes partial bulk success honestly", () => {
    const pending = summarizeActionBatch([
      {
        status: "SUCCEEDED",
        batchRequestedCount: 5,
        batchSkippedCount: 1,
        action: "ISSUE_CLOSE"
      },
      {
        status: "RUNNING",
        batchRequestedCount: 5,
        batchSkippedCount: 1,
        action: "ISSUE_CLOSE"
      }
    ]);

    assert.equal(pending?.finished, false);

    const finished = summarizeActionBatch([
      {
        status: "SUCCEEDED",
        batchRequestedCount: 5,
        batchSkippedCount: 1,
        action: "ISSUE_CLOSE"
      },
      {
        status: "SUCCEEDED",
        batchRequestedCount: 5,
        batchSkippedCount: 1,
        action: "ISSUE_CLOSE"
      },
      {
        status: "FAILED",
        batchRequestedCount: 5,
        batchSkippedCount: 1,
        action: "ISSUE_CLOSE"
      }
    ]);

    assert.deepEqual(
      {
        succeeded: finished?.succeeded,
        failed: finished?.failed,
        skipped: finished?.skipped,
        requested: finished?.requested,
        finished: finished?.finished
      },
      { succeeded: 2, failed: 1, skipped: 2, requested: 5, finished: true }
    );
    assert.match(finished?.title ?? "", /failures/i);

    const content = buildActionNotification(
      { ...actionRow, batchId: "batch_1" },
      finished
    );
    assert.equal(content.type, "action.bulk.summary");
    assert.equal(content.actionId, null);
    assert.equal(content.metadata?.targetKind, "batch");
  });

  it("detects one attention transition and one resolution", () => {
    const first = planAttentionTransitions({
      organizationId: "org_1",
      repository: { id: "repo_1", name: "repo", fullName: "acme/repo" },
      items: [attentionItem()],
      existing: [],
      now: new Date("2026-01-01T00:00:00.000Z")
    });

    assert.equal(first.events.length, 1);
    assert.equal(first.events[0]?.transition, "became_now");
    assert.equal(first.upserts.length, 1);
    assert.equal(first.upserts[0]?.severity, "NOW");
    assert.ok(first.upserts[0]?.notifiedAt);

    const state = first.upserts[0]!;
    const second = planAttentionTransitions({
      organizationId: "org_1",
      repository: { id: "repo_1", name: "repo", fullName: "acme/repo" },
      items: [attentionItem()],
      existing: [
        {
          id: state.id,
          subjectKind: state.subjectKind,
          subjectId: state.subjectId,
          number: state.number,
          title: state.title,
          htmlUrl: state.htmlUrl,
          severity: state.severity,
          reasonCode: state.reasonCode,
          active: state.active,
          lastBecameNowAt: state.lastBecameNowAt,
          notifiedAt: state.notifiedAt,
          resolvedAt: state.resolvedAt,
          firstDetectedAt: state.firstDetectedAt,
          lastDetectedAt: state.lastDetectedAt
        }
      ],
      now: new Date("2026-01-02T00:00:00.000Z")
    });

    assert.equal(second.events.length, 0);

    const resolved = planAttentionTransitions({
      organizationId: "org_1",
      repository: { id: "repo_1", name: "repo", fullName: "acme/repo" },
      items: [],
      existing: [
        {
          id: state.id,
          subjectKind: state.subjectKind,
          subjectId: state.subjectId,
          number: state.number,
          title: state.title,
          htmlUrl: state.htmlUrl,
          severity: state.severity,
          reasonCode: state.reasonCode,
          active: state.active,
          lastBecameNowAt: state.lastBecameNowAt,
          notifiedAt: state.notifiedAt,
          resolvedAt: state.resolvedAt,
          firstDetectedAt: state.firstDetectedAt,
          lastDetectedAt: state.lastDetectedAt
        }
      ],
      now: new Date("2026-01-03T00:00:00.000Z")
    });

    assert.equal(resolved.events.length, 1);
    assert.equal(resolved.events[0]?.transition, "resolved");
    assert.equal(resolved.events[0]?.title, "Needs attention");
    assert.equal(resolved.upserts[0]?.active, false);
  });

  it("does not persist soon/watch items that never became high severity", () => {
    const plan = planAttentionTransitions({
      organizationId: "org_1",
      repository: { id: "repo_1", name: "repo", fullName: "acme/repo" },
      items: [attentionItem({ severity: "soon" })],
      existing: [],
      now: new Date()
    });

    assert.equal(plan.events.length, 0);
    assert.equal(plan.upserts.length, 0);
  });

  it("extracts only supported GitHub activity and skips PR-backed issue events", () => {
    const base = {
      organizationId: "org_1",
      repositoryId: "repo_1",
      deliveryId: "delivery_1"
    };

    const opened = buildGithubActivityEvent({
      ...base,
      eventName: "issues",
      action: "opened",
      payload: {
        issue: {
          number: 5,
          title: "Issue",
          created_at: "2026-01-01T00:00:00.000Z"
        },
        sender: { id: 42, login: "octocat" }
      }
    });

    assert.equal(opened?.activity, "issue_opened");
    assert.equal(opened?.actorGithubId, "42");
    assert.equal(opened?.number, 5);

    const pullBackedIssue = buildGithubActivityEvent({
      ...base,
      eventName: "issues",
      action: "opened",
      payload: {
        issue: { number: 6, pull_request: { url: "x" }, created_at: "2026-01-01T00:00:00.000Z" }
      }
    });
    assert.equal(pullBackedIssue, null);

    const comment = buildGithubActivityEvent({
      ...base,
      eventName: "issue_comment",
      action: "created",
      payload: {
        issue: { number: 7 },
        comment: { id: 99, created_at: "2026-01-01T00:00:00.000Z" }
      }
    });
    assert.equal(comment?.activity, "issue_comment");
    assert.equal(comment?.githubCommentId, "99");

    assert.equal(
      buildGithubActivityEvent({
        ...base,
        eventName: "issues",
        action: "closed",
        payload: { issue: { number: 8 } }
      }),
      null
    );
  });
});
