import assert from "node:assert/strict";
import test from "node:test";

import {
  attentionRules,
  computeAttention,
  summarizeAttention,
  type AttentionIssueInput,
  type AttentionPullInput
} from "../src/intelligence/attention.js";

const now = new Date("2026-11-23T12:00:00.000Z");
const DAY = 86_400_000;
const daysAgo = (days: number): Date => new Date(now.getTime() - days * DAY);

const repositories = new Map([
  [
    "repo_1",
    { id: "repo_1", name: "tideway", fullName: "harbor-labs/tideway" }
  ],
  [
    "repo_2",
    { id: "repo_2", name: "kiln", fullName: "harbor-labs/kiln" }
  ]
]);

const issue = (overrides: Partial<AttentionIssueInput> = {}): AttentionIssueInput => ({
  id: "issue_1",
  number: 1,
  title: "An issue",
  htmlUrl: "https://example.test/issues/1",
  state: "OPEN",
  remoteCreatedAt: daysAgo(2),
  remoteUpdatedAt: daysAgo(1),
  assignees: [],
  labels: [],
  ...overrides
});

const pull = (overrides: Partial<AttentionPullInput> = {}): AttentionPullInput => ({
  id: "pull_1",
  number: 2,
  title: "A pull request",
  htmlUrl: "https://example.test/pulls/1",
  state: "OPEN",
  draft: false,
  remoteCreatedAt: daysAgo(2),
  labels: [],
  ...overrides
});

const build = (
  issues: { repositoryId: string; issue: AttentionIssueInput }[],
  pulls: { repositoryId: string; pull: AttentionPullInput }[] = []
) => computeAttention({ repositories, issues, pulls, now });

test("security labels outrank the unassigned rule and record both matches", () => {
  const items = build([
    {
      repositoryId: "repo_1",
      issue: issue({
        id: "security",
        number: 101,
        remoteCreatedAt: daysAgo(20),
        remoteUpdatedAt: daysAgo(5),
        labels: [{ name: "security" }]
      })
    }
  ]);

  assert.equal(items.length, 1);
  assert.equal(items[0]!.severity, "now");
  assert.equal(items[0]!.reason.code, "security_label");
  assert.equal(items[0]!.reason.message, "Security label, no decision");
  assert.deepEqual(
    new Set(items[0]!.matchedRules),
    new Set(["security_label", "unassigned"])
  );
  assert.equal(items[0]!.repository.fullName, "harbor-labs/tideway");
});

test("priority is severity, then age, with deterministic tie-breakers", () => {
  const items = build(
    [
      {
        repositoryId: "repo_1",
        issue: issue({
          id: "old",
          number: 102,
          remoteCreatedAt: daysAgo(35),
          remoteUpdatedAt: daysAgo(1)
        })
      },
      {
        repositoryId: "repo_1",
        issue: issue({
          id: "recent",
          number: 103,
          remoteCreatedAt: daysAgo(15),
          remoteUpdatedAt: daysAgo(1)
        })
      },
      {
        repositoryId: "repo_2",
        issue: issue({
          id: "stale",
          number: 104,
          remoteCreatedAt: daysAgo(120),
          remoteUpdatedAt: daysAgo(70),
          assignees: [{ login: "maintainer" }]
        })
      }
    ],
    [
      {
        repositoryId: "repo_1",
        pull: pull({
          id: "waiting",
          number: 201,
          remoteCreatedAt: daysAgo(15)
        })
      }
    ]
  );

  assert.deepEqual(
    items.map((item) => [item.id, item.severity, item.reason.code]),
    [
      ["old", "now", "unassigned"],
      ["waiting", "now", "waiting_review"],
      ["recent", "soon", "unassigned"],
      ["stale", "watch", "stale_activity"]
    ]
  );
});

test("all matching rules are reported but only the strongest becomes the reason", () => {
  const items = build([
    {
      repositoryId: "repo_1",
      issue: issue({
        id: "all",
        remoteCreatedAt: daysAgo(90),
        remoteUpdatedAt: daysAgo(70),
        labels: [{ name: "CVE" }]
      })
    }
  ]);

  assert.equal(items[0]!.reason.code, "security_label");
  assert.deepEqual(
    new Set(items[0]!.matchedRules),
    new Set(["security_label", "unassigned", "stale_activity"])
  );
});

test("duplicate signals produce exactly one item per conversation", () => {
  const duplicate = {
    repositoryId: "repo_1",
    issue: issue({ id: "same", remoteCreatedAt: daysAgo(35) })
  };

  const items = build([duplicate, duplicate]);
  assert.equal(items.length, 1);
});

test("closed work, short-lived drafts, and ready drafts do not surface", () => {
  const items = build(
    [
      {
        repositoryId: "repo_1",
        issue: issue({ id: "closed", state: "CLOSED", remoteCreatedAt: daysAgo(90) })
      }
    ],
    [
      {
        repositoryId: "repo_1",
        pull: pull({ id: "young-draft", draft: true, remoteCreatedAt: daysAgo(5) })
      },
      {
        repositoryId: "repo_1",
        pull: pull({ id: "young-ready", draft: false, remoteCreatedAt: daysAgo(2) })
      }
    ]
  );

  assert.equal(items.length, 0);
});

test("a long-lived draft is watch-only", () => {
  const items = build(
    [],
    [
      {
        repositoryId: "repo_1",
        pull: pull({
          id: "stale-draft",
          number: 301,
          draft: true,
          remoteCreatedAt: daysAgo(31)
        })
      }
    ]
  );

  assert.equal(items.length, 1);
  assert.equal(items[0]!.severity, "watch");
  assert.equal(items[0]!.reason.code, "stale_draft");
  assert.equal(items[0]!.reason.thresholdDays, 30);
});

test("invalid timestamps never create a recommendation", () => {
  const items = build([
    {
      repositoryId: "repo_1",
      issue: issue({
        id: "invalid",
        remoteCreatedAt: new Date("not-a-date"),
        remoteUpdatedAt: new Date("not-a-date")
      })
    }
  ]);

  assert.equal(items.length, 0);
});

test("items from an unknown repository are ignored", () => {
  const items = build([
    { repositoryId: "missing", issue: issue({ remoteCreatedAt: daysAgo(40) }) }
  ]);

  assert.equal(items.length, 0);
});

test("summary counts are computed before the response is sliced", () => {
  const items = build(
    [
      {
        repositoryId: "repo_1",
        issue: issue({ id: "one", remoteCreatedAt: daysAgo(40) })
      },
      {
        repositoryId: "repo_2",
        issue: issue({ id: "two", remoteCreatedAt: daysAgo(16) })
      }
    ],
    [
      {
        repositoryId: "repo_1",
        pull: pull({ id: "three", remoteCreatedAt: daysAgo(20) })
      }
    ]
  );

  const summary = summarizeAttention(items, 2);

  assert.equal(summary.total, 3);
  assert.equal(summary.returned, 2);
  assert.equal(summary.now, 2);
  assert.equal(summary.soon, 1);
  assert.equal(summary.watch, 0);
  assert.equal(summary.issues, 2);
  assert.equal(summary.pulls, 1);
  assert.equal(summary.repositories, 2);
});

test("rule metadata matches the implemented thresholds", () => {
  const rules = attentionRules();

  assert.deepEqual(
    rules.map((rule) => [rule.code, rule.severity, rule.thresholdDays]),
    [
      ["security_label", "now", 7],
      ["unassigned", "soon", 14],
      ["waiting_review", "soon", 7],
      ["stale_activity", "watch", 60],
      ["stale_draft", "watch", 30]
    ]
  );
});
