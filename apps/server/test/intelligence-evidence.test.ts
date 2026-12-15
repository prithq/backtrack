import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildContributorContext,
  buildReviewContext
} from "../src/intelligence/evidence/contributors.js";
import { assessQuality } from "../src/intelligence/evidence/quality.js";
import { rankRelationships } from "../src/intelligence/evidence/relationships.js";
import { classifyStaleness } from "../src/intelligence/evidence/staleness.js";
import type {
  EvidenceEvent,
  EvidenceResource,
  RelationshipDto
} from "../src/intelligence/evidence/types.js";

const NOW = new Date("2026-12-15T12:00:00.000Z");
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

const quality = (input: {
  kind?: "issue" | "pull";
  title?: string;
  body?: string | null;
  labels?: string[];
  draft?: boolean;
}) =>
  assessQuality({
    kind: input.kind ?? "issue",
    title: input.title ?? "Something is wrong",
    body: input.body ?? null,
    labels: input.labels ?? [],
    draft: input.draft ?? false
  });

const event = (
  kind: EvidenceEvent["kind"],
  days: number,
  actorId: string,
  actorLogin: string,
  extras: Partial<EvidenceEvent> = {}
): EvidenceEvent => ({
  at: daysAgo(days),
  actorId,
  actorLogin,
  kind,
  summary: kind === "created" ? "Issue opened" : "Comment",
  body: null,
  ...extras
});

const resource = (overrides: Partial<EvidenceResource> = {}): EvidenceResource => ({
  id: "issue-1",
  kind: "issue",
  number: 1,
  title: "Reconnect loop after sleep",
  body: "The client reconnects in a loop after the machine wakes up.",
  state: "OPEN",
  draft: false,
  htmlUrl: "https://github.com/acme/core/issues/1",
  repository: { id: "repo-1", name: "core", fullName: "acme/core" },
  author: { id: "author", login: "author", accountType: "USER" },
  labels: [],
  assignees: [],
  createdAt: daysAgo(30),
  updatedAt: daysAgo(20),
  commentsCount: 0,
  requestedReviewers: [],
  events: [event("created", 30, "author", "author")],
  reviews: [],
  ...overrides
});

describe("contribution quality assessment", () => {
  it("flags a bug report with no reproduction steps", () => {
    const result = quality({
      title: "Crash on startup",
      body: "The application crashes on startup. Expected it to open. It closes immediately with an error.",
      labels: ["bug"]
    });

    assert.equal(result.issueType, "bug");
    assert.ok(
      result.findings.some((finding) => finding.code === "missing_reproduction_steps")
    );
    assert.equal(result.status, "needs_clarification");
  });

  it("does not flag reproduction steps when a clear numbered reproduction is present", () => {
    const result = quality({
      title: "Crash on startup",
      body: [
        "## Steps to reproduce",
        "1. Install version 1.2.3",
        "2. Start the client with --debug",
        "3. Wait for the first WebSocket frame",
        "## Expected behavior",
        "The client stays connected.",
        "## Actual behavior",
        "The process exits with a timeout error.",
        "## Environment",
        "Node 24, Linux 6.8",
        "## Logs",
        "```",
        "Error: timeout after 30s",
        "```"
      ].join("\n"),
      labels: ["bug"]
    });

    assert.equal(result.issueType, "bug");
    assert.ok(
      !result.findings.some((finding) => finding.code === "missing_reproduction_steps")
    );
    assert.ok(
      !result.findings.some((finding) => finding.code === "missing_expected_behavior")
    );
    assert.ok(
      !result.findings.some((finding) => finding.code === "missing_actual_behavior")
    );
  });

  it("does not apply reproduction requirements to an enhancement", () => {
    const result = quality({
      title: "Add a reconnect budget",
      body: [
        "Currently the reconnect loop retries forever.",
        "This is painful for laptop users because every sleep creates a burst of traffic.",
        "The client should stop after five attempts and show a clear message."
      ].join("\n"),
      labels: ["enhancement"]
    });

    assert.equal(result.issueType, "enhancement");
    assert.ok(
      !result.findings.some((finding) => finding.code === "missing_reproduction_steps")
    );
    assert.equal(result.status, "ready_for_review");
  });

  it("flags missing testing information on a pull request without claiming tests do not exist", () => {
    const result = quality({
      kind: "pull",
      title: "Fix reconnect backoff",
      body: [
        "## Summary",
        "This changes the reconnect loop to use a bounded backoff.",
        "## Why",
        "The previous loop retried forever after sleep."
      ].join("\n")
    });

    const finding = result.findings.find(
      (entry) => entry.code === "missing_testing_information"
    );
    assert.ok(finding);
    assert.match(finding!.summary, /does not say how the change was tested/i);
    assert.match(finding!.whyItMatters, /not a claim that no tests exist/i);
  });

  it("treats a complete pull request description as ready", () => {
    const result = quality({
      kind: "pull",
      title: "Fix reconnect backoff",
      body: [
        "## Summary",
        "This changes the reconnect loop to use a bounded backoff.",
        "## Why",
        "The previous loop retried forever after sleep.",
        "## Testing",
        "Ran `pnpm test` and added a reconnect-loop test.",
        "## Breaking changes",
        "None."
      ].join("\n")
    });

    assert.equal(result.status, "ready_for_review");
    assert.equal(result.findings.filter((entry) => entry.status === "open").length, 0);
  });

  it("returns unknown classification without pretending the issue type is known", () => {
    const result = quality({
      title: "Question about the project",
      body: "I am not sure where to start. Which package should I look at first?",
      labels: []
    });

    assert.equal(result.issueType, "unknown");
    assert.ok(result.typeEvidence.some((evidence) => /No bug, enhancement/.test(evidence.detail)));
  });

  it("keeps a dismissed finding hidden while the evidence is unchanged", () => {
    const base = quality({
      title: "Crash on startup",
      body: "The application crashes on startup. Expected it to open. It closes immediately with an error.",
      labels: ["bug"]
    });
    const target = base.findings.find((finding) => finding.code === "missing_reproduction_steps")!;

    const result = assessQuality(
      {
        kind: "issue",
        title: "Crash on startup",
        body: "The application crashes on startup. Expected it to open. It closes immediately with an error.",
        labels: ["bug"],
        draft: false
      },
      [
        {
          key: target.code,
          value: "DISMISSED",
          evidenceSignature: target.evidenceSignature,
          note: null,
          createdAt: NOW,
          actorName: "Maintainer"
        }
      ]
    );

    const reconsidered = result.findings.find((finding) => finding.code === target.code)!;
    assert.equal(reconsidered.status, "dismissed");
    assert.equal(result.dismissedCount, 1);
  });

  it("reconsiders a dismissed finding when the contribution changes materially", () => {
    const before = quality({
      title: "Crash on startup",
      body: "The application crashes on startup. Expected it to open. It closes immediately with an error.",
      labels: ["bug"]
    });
    const target = before.findings.find((finding) => finding.code === "missing_reproduction_steps")!;

    const after = assessQuality(
      {
        kind: "issue",
        title: "Crash on startup",
        body: "The application crashes on startup. I added more logs but still have no steps.",
        labels: ["bug"],
        draft: false
      },
      [
        {
          key: target.code,
          value: "DISMISSED",
          evidenceSignature: target.evidenceSignature,
          note: null,
          createdAt: NOW,
          actorName: "Maintainer"
        }
      ]
    );

    const reconsidered = after.findings.find((finding) => finding.code === target.code)!;
    assert.equal(reconsidered.status, "open");
    assert.equal(reconsidered.reconsidered, true);
  });
});

const related = (
  overrides: Partial<{
    id: string;
    kind: "issue" | "pull";
    number: number;
    title: string;
    body: string;
    state: string;
    repositoryId: string;
    labels: string[];
    updatedAt: Date;
  }> = {}
) => ({
  id: overrides.id ?? "issue-2",
  kind: overrides.kind ?? ("issue" as const),
  number: overrides.number ?? 2,
  title: overrides.title ?? "Reconnect loop after sleep",
  body: overrides.body ?? "The client reconnects in a loop after the machine wakes up.",
  state: overrides.state ?? "OPEN",
  htmlUrl: "https://github.com/acme/core/issues/2",
  repository: { id: overrides.repositoryId ?? "repo-1", name: "core", fullName: "acme/core" },
  labels: overrides.labels ?? [],
  updatedAt: overrides.updatedAt ?? daysAgo(2)
});

const subject = related({ id: "issue-1", number: 1 });

describe("relationship suggestions", () => {
  it("finds an exact-title candidate as a potential duplicate", () => {
    const result = rankRelationships(subject, [related({ title: "Reconnect loop after sleep" })]);

    assert.equal(result.length, 1);
    assert.equal(result[0]!.type, "potential_duplicate");
    assert.equal(result[0]!.confidence, "high");
    assert.ok(result[0]!.evidence.some((entry) => entry.label === "Exact title match"));
  });

  it("does not surface a weak title-only similarity", () => {
    const result = rankRelationships(subject, [
      related({
        title: "Improve the reconnect UI",
        body: "The settings dialog should show a clearer reconnect state."
      })
    ]);

    assert.equal(result.length, 0);
  });

  it("uses a shared error signature to suggest the same underlying bug", () => {
    const error = "Error: websocket closed unexpectedly with code 1006";
    const result = rankRelationships(
      related({ id: "issue-1", number: 1, body: `The client fails after sleep. ${error}` }),
      [related({ id: "issue-2", number: 2, title: "Socket drops on wake", body: `After waking, ${error}` })]
    );

    assert.equal(result.length, 1);
    assert.equal(result[0]!.type, "same_underlying_bug");
    assert.ok(result[0]!.evidence.some((entry) => entry.label === "Shared error signature"));
  });

  it("distinguishes an explicit reference as related rather than duplicate", () => {
    const result = rankRelationships(
      related({ body: "This is the same issue as #42 but with a different reproduction." }),
      [related({ id: "issue-42", number: 42, title: "Provider adapter fails on wake" })]
    );

    assert.equal(result.length, 1);
    assert.equal(result[0]!.type, "related");
    assert.ok(result[0]!.evidence.some((entry) => entry.label === "Explicit reference"));
  });

  it("hides a dismissed suggestion and resurfaces it after evidence changes", () => {
    const candidate = related();
    const initial = rankRelationships(subject, [candidate]);
    const decision = {
      key: initial[0]!.key,
      value: "DISMISSED" as const,
      evidenceSignature: initial[0]!.evidenceSignature,
      note: null,
      createdAt: NOW
    };

    assert.equal(rankRelationships(subject, [candidate], [decision]).length, 0);

    const changed = rankRelationships(
      subject,
      [related({ body: "The client reconnects in a loop after sleep. New stack trace included." })],
      [decision]
    );
    assert.equal(changed.length, 1);
    assert.equal(changed[0]!.reconsidered, true);
  });

  it("keeps candidates inside the repository and bounds the result", () => {
    const foreign = related({ id: "foreign", repositoryId: "repo-2", title: "Reconnect loop after sleep" });
    const many = Array.from({ length: 6 }, (_, index) =>
      related({
        id: `candidate-${index}`,
        number: 10 + index,
        title: "Reconnect loop after sleep",
        updatedAt: daysAgo(index)
      })
    );
    const result: RelationshipDto[] = rankRelationships(subject, [foreign, ...many]);

    assert.ok(!result.some((entry) => entry.candidate.id === "foreign"));
    assert.equal(result.length, 3);
    assert.equal(new Set(result.map((entry) => entry.candidate.id)).size, 3);
  });
});

describe("contributor and review context", () => {
  it("uses repository history rather than account age to identify a first contribution", () => {
    const context = buildContributorContext(
      {
        author: { id: "author", login: "first-timer", accountType: "USER" },
        currentIssueId: "issue-1",
        earliestIssueId: "issue-1",
        contributionCount: 1,
        state: "OPEN"
      },
      [event("created", 20, "author", "author")],
      daysAgo(20)
    );

    assert.equal(context.isFirstTimeContributor, true);
    assert.equal(context.priorContributions, 0);
    assert.equal(context.awaitingFirstResponse, true);
    assert.equal(context.firstResponseDays, null);
  });

  it("calculates the first response and does not treat a prior contributor as new", () => {
    const context = buildContributorContext(
      {
        author: { id: "author", login: "returning", accountType: "USER" },
        currentIssueId: "issue-2",
        earliestIssueId: "issue-1",
        contributionCount: 4,
        state: "OPEN"
      },
      [
        event("created", 20, "author", "author"),
        event("comment", 18, "maintainer", "maintainer")
      ],
      daysAgo(20)
    );

    assert.equal(context.isFirstTimeContributor, false);
    assert.equal(context.priorContributions, 3);
    assert.equal(context.firstResponseDays, 2);
    assert.equal(context.awaitingFirstResponse, false);
  });

  it("returns unknown context for a deleted or inaccessible author", () => {
    const context = buildContributorContext(
      {
        author: null,
        currentIssueId: "issue-3",
        earliestIssueId: null,
        contributionCount: null,
        state: "OPEN"
      },
      [],
      daysAgo(10)
    );

    assert.equal(context.author, null);
    assert.equal(context.isFirstTimeContributor, null);
    assert.equal(context.firstResponseDays, null);
    assert.match(context.limitations[0]!, /missing or deleted/);
  });

  it("summarises review context without a score", () => {
    const context = buildReviewContext(
      ["reviewer"],
      [
        {
          state: "CHANGES_REQUESTED",
          submittedAt: daysAgo(12),
          authorId: "reviewer",
          authorLogin: "reviewer",
          body: "Please add a test."
        }
      ],
      "author",
      daysAgo(20)
    );

    assert.deepEqual(context.requestedReviewers, ["reviewer"]);
    assert.equal(context.reviewState, "changes_requested");
    assert.equal(context.firstReviewDays, 8);
    assert.ok(context.evidence.some((entry) => /first review/i.test(entry.label)));
  });
});

describe("context-aware staleness", () => {
  it("classifies a changes-requested review as waiting for the contributor", () => {
    const result = classifyStaleness(
      resource({
        kind: "pull",
        events: [
          event("created", 20, "author", "author"),
          event("review", 10, "reviewer", "reviewer", {
            reviewState: "CHANGES_REQUESTED"
          })
        ],
        reviews: [
          {
            state: "CHANGES_REQUESTED",
            submittedAt: daysAgo(10),
            authorId: "reviewer",
            authorLogin: "reviewer",
            body: "Please add a test."
          }
        ]
      }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );

    assert.equal(result.state, "waiting_for_contributor");
    assert.equal(result.confidence, "high");
  });

  it("classifies an author's unanswered comment as waiting for a maintainer", () => {
    const result = classifyStaleness(
      resource({
        events: [
          event("created", 40, "author", "author"),
          event("comment", 20, "author", "author")
        ]
      }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );

    assert.equal(result.state, "waiting_for_maintainer");
    assert.equal(result.lastResponse, null);
  });

  it("classifies an unreviewed ready pull request as waiting for review", () => {
    const result = classifyStaleness(
      resource({
        kind: "pull",
        requestedReviewers: ["reviewer"],
        events: [event("created", 12, "author", "author")]
      }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );

    assert.equal(result.state, "waiting_for_review");
    assert.match(result.summary, /@reviewer/);
  });

  it("respects a blocked label without inferring closure", () => {
    const result = classifyStaleness(
      resource({ labels: ["blocked"], events: [event("created", 40, "author", "author")] }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );

    assert.equal(result.state, "blocked");
    assert.equal(result.canOverride, true);
  });

  it("exempts security and help-wanted conversations", () => {
    const security = classifyStaleness(
      resource({ labels: ["security"], events: [event("created", 100, "author", "author")] }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );
    assert.equal(security.state, "exempt");
    assert.equal(security.exemption?.code, "security_label");

    const help = classifyStaleness(
      resource({ labels: ["help wanted"], events: [event("created", 100, "author", "author")] }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );
    assert.equal(help.state, "exempt");
    assert.equal(help.exemption?.code, "help_wanted");
  });

  it("treats a recent conversation as recently active rather than stale", () => {
    const result = classifyStaleness(
      resource({ events: [event("created", 20, "author", "author"), event("comment", 2, "reviewer", "reviewer")] }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );

    assert.equal(result.state, "recently_active");
  });

  it("applies a maintainer override and keeps the evidence", () => {
    const result = classifyStaleness(
      resource({ events: [event("created", 40, "author", "author")] }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 },
      [
        {
          value: "waiting_for_contributor",
          note: "Design feedback is pending from the author.",
          actor: { id: "maintainer", name: "Maintainer" },
          createdAt: NOW
        }
      ]
    );

    assert.equal(result.state, "waiting_for_contributor");
    assert.equal(result.override?.note, "Design feedback is pending from the author.");
    assert.ok(result.evidence.some((entry) => entry.source === "decision"));
  });

  it("returns unknown when another participant replied without a clear next step", () => {
    const result = classifyStaleness(
      resource({
        events: [
          event("created", 30, "author", "author"),
          event("comment", 10, "someone", "someone", {
            body: "I saw this too on a different setup."
          })
        ]
      }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );

    assert.equal(result.state, "unknown");
  });

  it("marks closed conversations as resolved and never closes anything", () => {
    const result = classifyStaleness(
      resource({ state: "CLOSED", events: [event("created", 30, "author", "author")] }),
      { now: NOW, graceDays: 7, abandonedAfterDays: 180 }
    );

    assert.equal(result.state, "resolved");
    assert.equal(result.canOverride, false);
  });
});
