import assert from "node:assert/strict";
import test from "node:test";

import type { IssueListItem, PullRequestListItem, Repository } from "./api/types";
import { buildAttention } from "./attention";

const now = new Date("2026-11-23T12:00:00.000Z").getTime();
const daysAgo = (days: number): string => new Date(now - days * 86_400_000).toISOString();

const repository = {
  id: "repo_1",
  organizationId: "org_1",
  name: "tideway",
  fullName: "harbor-labs/tideway",
  ownerLogin: "harbor-labs"
} as unknown as Repository;

function issue(overrides: Partial<IssueListItem>): IssueListItem {
  return {
    id: "issue_1",
    number: 1,
    title: "An issue",
    state: "OPEN",
    stateReason: null,
    locked: false,
    commentsCount: 0,
    htmlUrl: "https://example.test/issues/1",
    remoteCreatedAt: daysAgo(2),
    remoteUpdatedAt: daysAgo(1),
    remoteClosedAt: null,
    githubIssueId: "1",
    author: null,
    assignees: [],
    labels: [],
    milestone: null,
    pullRequest: null,
    ...overrides
  };
}

function pull(overrides: Partial<PullRequestListItem>): PullRequestListItem {
  return {
    id: "pull_1",
    githubPullRequestId: "1",
    state: "OPEN",
    draft: false,
    merged: false,
    mergedAt: null,
    baseRef: "main",
    headRef: "feat",
    additions: 1,
    deletions: 1,
    changedFiles: 1,
    commitsCount: 1,
    reviewCommentsCount: 0,
    htmlUrl: "https://example.test/pulls/1",
    remoteCreatedAt: daysAgo(2),
    remoteUpdatedAt: daysAgo(1),
    author: null,
    issue: {
      id: "issue_2",
      number: 2,
      title: "A pull request",
      commentsCount: 0,
      labels: []
    },
    ...overrides
  };
}

test("security-labelled issues outrank the generic unassigned rule", () => {
  const items = buildAttention(
    repository,
    [
      issue({
        id: "security",
        number: 101,
        title: "Security",
        remoteCreatedAt: daysAgo(20),
        labels: [{ label: { name: "security", color: null } }]
      })
    ],
    [],
    now
  );

  assert.equal(items.length, 1);
  assert.equal(items[0]!.severity, "now");
  assert.equal(items[0]!.reason, "Security label, no decision");
});

test("unassigned issues and waiting pull requests are ranked by severity and age", () => {
  const items = buildAttention(
    repository,
    [
      issue({
        id: "old",
        number: 102,
        title: "Old unassigned",
        remoteCreatedAt: daysAgo(35)
      }),
      issue({
        id: "recent",
        number: 103,
        title: "Recent unassigned",
        remoteCreatedAt: daysAgo(15)
      })
    ],
    [
      pull({
        id: "pull",
        issue: {
          id: "pull-issue",
          number: 201,
          title: "Waiting pull",
          commentsCount: 0,
          labels: []
        },
        remoteCreatedAt: daysAgo(15)
      })
    ],
    now
  );

  assert.deepEqual(
    items.map((item) => [item.number, item.severity, item.reason]),
    [
      [102, "now", "Unassigned for 35 days"],
      [201, "now", "Waiting 15 days for review"],
      [103, "soon", "Unassigned for 15 days"]
    ]
  );
});

test("closed work and short-lived drafts do not enter the ledger", () => {
  const items = buildAttention(
    repository,
    [issue({ id: "closed", state: "CLOSED", remoteCreatedAt: daysAgo(90) })],
    [
      pull({
        id: "draft",
        draft: true,
        remoteCreatedAt: daysAgo(5)
      })
    ],
    now
  );

  assert.equal(items.length, 0);
});

test("stale issues enter at watch severity", () => {
  const items = buildAttention(
    repository,
    [
      issue({
        id: "stale",
        number: 400,
        state: "OPEN",
        remoteCreatedAt: daysAgo(120),
        remoteUpdatedAt: daysAgo(70),
        assignees: [{ actor: { login: "maintainer", avatarUrl: null } }]
      })
    ],
    [],
    now
  );

  assert.equal(items.length, 1);
  assert.equal(items[0]!.severity, "watch");
  assert.equal(items[0]!.reason, "No activity for 70 days");
});
