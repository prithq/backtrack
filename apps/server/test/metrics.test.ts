import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";

import type * as GitHubModule from "@backtrack/github";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  createFixture,
  destroyFixture,
  hasTestDatabase,
  loadModules,
  type Fixture,
  type TestModules
} from "./helpers.js";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

/**
 * Deterministic metrics tests.
 *
 * Each test seeds a minimal, explicit dataset and asserts an exact value, so a
 * definition change cannot silently pass. A fixed `now` keeps every window
 * calculation reproducible.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;
const NOW = new Date("2026-06-30T12:00:00.000Z");

let github: typeof GitHubModule;

const loadGithub = async (): Promise<typeof GitHubModule> => {
  github ??= await import("@backtrack/github");
  return github;
};

describeIntegration("maintenance metrics", () => {
  let modules: TestModules;
  let fixture: Fixture;

  before(async () => {
    await assertIntegrationPrerequisites();
    github = await loadGithub();
    modules = await loadModules();
  });

  beforeEach(async () => {
    fixture = await createFixture(modules.prisma);
  });

  after(async () => {
    await modules.prisma.$disconnect();
  });

  const config = {
    staleIssueDays: 30,
    stalePullRequestDays: 14,
    activeContributorDays: 30
  };

  /** Creates a GitHub actor and returns its local id. */
  const createActor = async (
    githubId: number,
    login: string,
    type: "USER" | "BOT" = "USER"
  ): Promise<string> => {
    const row = await modules.prisma.gitHubActor.upsert({
      where: { githubId: BigInt(githubId) },
      create: {
        githubId: BigInt(githubId),
        login,
        accountType: type
      },
      update: {},
      select: { id: true }
    });

    return row.id;
  };

  const seedIssue = async (input: {
    number: number;
    state: "OPEN" | "CLOSED";
    createdAt: Date;
    updatedAt: Date;
    closedAt?: Date | null;
    authorId: string | null;
    assignees?: string[];
  }): Promise<string> => {
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        githubIssueId: BigInt(9_000_000 + input.number),
        number: input.number,
        title: `Issue ${input.number}`,
        state: input.state,
        authorId: input.authorId,
        htmlUrl: `https://github.com/x/y/issues/${input.number}`,
        remoteCreatedAt: input.createdAt,
        remoteUpdatedAt: input.updatedAt,
        remoteClosedAt: input.closedAt ?? null,
        assignees: {
          create: (input.assignees ?? []).map((actorId) => ({ actorId }))
        }
      },
      select: { id: true }
    });

    return issue.id;
  };

  const seedComment = async (input: {
    issueId: string;
    githubId: number;
    authorId: string | null;
    createdAt: Date;
  }): Promise<void> => {
    await modules.prisma.issueComment.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        issueId: input.issueId,
        githubCommentId: BigInt(input.githubId),
        authorId: input.authorId,
        body: "reply",
        htmlUrl: "https://github.com/x/y/issues/1#c",
        remoteCreatedAt: input.createdAt,
        remoteUpdatedAt: input.createdAt
      }
    });
  };

  const seedPullRequest = async (input: {
    number: number;
    state: "OPEN" | "CLOSED" | "MERGED";
    draft?: boolean;
    createdAt: Date;
    updatedAt: Date;
    mergedAt?: Date | null;
    authorId: string | null;
  }): Promise<{ issueId: string; pullRequestId: string }> => {
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        githubIssueId: BigInt(8_000_000 + input.number),
        number: input.number,
        title: `PR ${input.number}`,
        state: input.state === "OPEN" ? "OPEN" : "CLOSED",
        authorId: input.authorId,
        htmlUrl: `https://github.com/x/y/pull/${input.number}`,
        remoteCreatedAt: input.createdAt,
        remoteUpdatedAt: input.updatedAt,
        remoteClosedAt: input.state === "OPEN" ? null : input.updatedAt
      },
      select: { id: true }
    });

    const pull = await modules.prisma.pullRequest.create({
      data: {
        issueId: issue.id,
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        githubPullRequestId: BigInt(7_000_000 + input.number),
        authorId: input.authorId,
        state: input.state,
        draft: input.draft ?? false,
        merged: input.state === "MERGED",
        mergedAt: input.mergedAt ?? null,
        baseRef: "main",
        headRef: `feature-${input.number}`,
        htmlUrl: `https://github.com/x/y/pull/${input.number}`,
        remoteCreatedAt: input.createdAt,
        remoteUpdatedAt: input.updatedAt
      },
      select: { id: true }
    });

    return { issueId: issue.id, pullRequestId: pull.id };
  };

  const calculate = () =>
    github.calculateRepositoryMetrics({
      client: modules.prisma,
      repositoryId: fixture.repositoryId,
      window: "30d",
      now: NOW,
      config
    });

  it("returns valid zero metrics for an empty repository", async () => {
    const metrics = await calculate();

    assert.equal(metrics.openIssues, 0);
    assert.equal(metrics.closedIssuesInPeriod, 0);
    assert.equal(metrics.openPullRequests, 0);
    assert.equal(metrics.activeContributors30d, 0);
    // No samples must be null, never 0: "no data" is not "instant response".
    assert.equal(metrics.avgIssueFirstResponseSeconds, null);
    assert.equal(metrics.avgPullRequestFirstReviewSeconds, null);
    assert.equal(metrics.avgPullRequestMergeCycleSeconds, null);

    await destroyFixture(modules.prisma, fixture);
  });

  it("counts open, closed-in-period and unassigned issues", async () => {
    const alice = await createActor(910_001, "alice");
    const bot = await createActor(910_002, "renovate", "BOT");

    // Open, assigned, recently updated.
    await seedIssue({
      number: 1,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 5 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 1 * DAY_MS),
      authorId: alice,
      assignees: [alice]
    });

    // Open, unassigned.
    await seedIssue({
      number: 2,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 2 * DAY_MS),
      authorId: bot
    });

    // Closed inside the 30-day window.
    await seedIssue({
      number: 3,
      state: "CLOSED",
      createdAt: new Date(NOW.getTime() - 20 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 3 * DAY_MS),
      closedAt: new Date(NOW.getTime() - 3 * DAY_MS),
      authorId: alice
    });

    // Closed outside the window.
    await seedIssue({
      number: 4,
      state: "CLOSED",
      createdAt: new Date(NOW.getTime() - 200 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 100 * DAY_MS),
      closedAt: new Date(NOW.getTime() - 100 * DAY_MS),
      authorId: alice
    });

    const metrics = await calculate();

    assert.equal(metrics.openIssues, 2);
    assert.equal(metrics.closedIssuesInPeriod, 1, "only the in-window close counts");
    assert.equal(metrics.unassignedOpenIssues, 1);

    await destroyFixture(modules.prisma, fixture);
  });

  it("excludes pull-request-backed conversations from issue metrics", async () => {
    const alice = await createActor(910_201, "alice");
    const dave = await createActor(910_202, "dave");

    // Real issues: one open, one closed in-window, one stale.
    await seedIssue({
      number: 1,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 1 * DAY_MS),
      authorId: alice
    });
    await seedIssue({
      number: 3,
      state: "CLOSED",
      createdAt: new Date(NOW.getTime() - 20 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 2 * DAY_MS),
      closedAt: new Date(NOW.getTime() - 2 * DAY_MS),
      authorId: alice
    });
    await seedIssue({
      number: 5,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 60 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 40 * DAY_MS),
      authorId: alice
    });

    // PR-backed conversations with the same shapes must not contribute.
    await seedPullRequest({
      number: 2,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 1 * DAY_MS),
      authorId: alice
    });
    await seedPullRequest({
      number: 4,
      state: "CLOSED",
      createdAt: new Date(NOW.getTime() - 20 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 2 * DAY_MS),
      authorId: alice
    });
    const stalePull = await seedPullRequest({
      number: 6,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 60 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 40 * DAY_MS),
      authorId: alice
    });

    // A comment on a PR must not create an issue first-response sample.
    await seedComment({
      issueId: stalePull.issueId,
      githubId: 9_500_001,
      authorId: dave,
      createdAt: new Date(NOW.getTime() - 39 * DAY_MS)
    });

    const metrics = await calculate();

    assert.equal(metrics.openIssues, 2, "only real issues count");
    assert.equal(metrics.closedIssuesInPeriod, 1);
    assert.equal(metrics.staleOpenIssues, 1);
    assert.equal(metrics.unassignedOpenIssues, 2);
    assert.equal(
      metrics.avgIssueFirstResponseSeconds,
      null,
      "a PR comment is not an issue first response"
    );

    await destroyFixture(modules.prisma, fixture);
  });

  it("defines stale issues by inactivity, not creation age", async () => {
    const alice = await createActor(910_101, "alice");

    // Created long ago but updated recently: NOT stale.
    await seedIssue({
      number: 1,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 365 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 1 * DAY_MS),
      authorId: alice
    });

    // Created recently but untouched for 31 days: stale.
    await seedIssue({
      number: 2,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 40 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 31 * DAY_MS),
      authorId: alice
    });

    // Open, 29 days quiet: not stale (boundary).
    await seedIssue({
      number: 3,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 100 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 29 * DAY_MS),
      authorId: alice
    });

    const metrics = await calculate();

    assert.equal(metrics.staleOpenIssues, 1, "only the 31-day-quiet issue is stale");

    await destroyFixture(modules.prisma, fixture);
  });

  it("excludes the issue author and bots from first response", async () => {
    const author = await createActor(910_201, "author");
    const bot = await createActor(910_202, "ci-bot", "BOT");
    const helper = await createActor(910_203, "helper");

    const issueId = await seedIssue({
      number: 1,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 1 * DAY_MS),
      authorId: author
    });

    // Author's own comment: ignored.
    await seedComment({
      issueId,
      githubId: 700_001,
      authorId: author,
      createdAt: new Date(NOW.getTime() - 9 * DAY_MS)
    });

    // Bot comment: ignored.
    await seedComment({
      issueId,
      githubId: 700_002,
      authorId: bot,
      createdAt: new Date(NOW.getTime() - 8 * DAY_MS)
    });

    // Human responder 2 days after creation: this is the first response.
    await seedComment({
      issueId,
      githubId: 700_003,
      authorId: helper,
      createdAt: new Date(NOW.getTime() - 8 * DAY_MS)
    });

    // Later comment must not change the first-response figure.
    await seedComment({
      issueId,
      githubId: 700_004,
      authorId: helper,
      createdAt: new Date(NOW.getTime() - 1 * DAY_MS)
    });

    const metrics = await calculate();

    assert.equal(
      metrics.avgIssueFirstResponseSeconds,
      (2 * DAY_MS) / 1_000,
      "first response is measured from creation to the first human non-author comment"
    );

    await destroyFixture(modules.prisma, fixture);
  });

  it("defines and counts stale pull requests separately from drafts", async () => {
    const alice = await createActor(910_301, "alice");

    await seedPullRequest({
      number: 1,
      state: "OPEN",
      draft: true,
      createdAt: new Date(NOW.getTime() - 3 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 1 * DAY_MS),
      authorId: alice
    });

    // Open, 15 days quiet: stale (threshold is 14).
    await seedPullRequest({
      number: 2,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 30 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 15 * DAY_MS),
      authorId: alice
    });

    // Open, 13 days quiet: not stale.
    await seedPullRequest({
      number: 3,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 30 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 13 * DAY_MS),
      authorId: alice
    });

    const metrics = await calculate();

    assert.equal(metrics.openPullRequests, 3);
    assert.equal(metrics.draftPullRequests, 1);
    assert.equal(metrics.staleOpenPullRequests, 1);

    await destroyFixture(modules.prisma, fixture);
  });

  it("excludes the PR author and bots from first review", async () => {
    const author = await createActor(910_401, "author");
    const bot = await createActor(910_402, "review-bot", "BOT");
    const reviewer = await createActor(910_403, "reviewer");

    const { pullRequestId } = await seedPullRequest({
      number: 1,
      state: "OPEN",
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 1 * DAY_MS),
      authorId: author
    });

    const seedReview = async (
      githubId: number,
      authorId: string,
      submittedAt: Date,
      state: "APPROVED" | "COMMENTED" | "PENDING" = "COMMENTED"
    ): Promise<void> => {
      await modules.prisma.pullRequestReview.create({
        data: {
          organizationId: fixture.organizationId,
          repositoryId: fixture.repositoryId,
          pullRequestId,
          githubReviewId: BigInt(githubId),
          authorId,
          state,
          submittedAt: state === "PENDING" ? null : submittedAt,
          remoteUpdatedAt: submittedAt
        }
      });
    };

    // Author self-review, bot review, and a pending review: all excluded.
    await seedReview(600_001, author, new Date(NOW.getTime() - 9 * DAY_MS));
    await seedReview(600_002, bot, new Date(NOW.getTime() - 8 * DAY_MS));
    await seedReview(600_003, reviewer, new Date(NOW.getTime() - 7 * DAY_MS), "PENDING");
    // Real human review 3 days after opening.
    await seedReview(600_004, reviewer, new Date(NOW.getTime() - 7 * DAY_MS), "APPROVED");

    const metrics = await calculate();

    assert.equal(metrics.avgPullRequestFirstReviewSeconds, (3 * DAY_MS) / 1_000);

    await destroyFixture(modules.prisma, fixture);
  });

  it("calculates merge cycle time from creation to merge", async () => {
    const alice = await createActor(910_501, "alice");

    // Merged inside the window: 4 days.
    await seedPullRequest({
      number: 1,
      state: "MERGED",
      createdAt: new Date(NOW.getTime() - 10 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 6 * DAY_MS),
      mergedAt: new Date(NOW.getTime() - 6 * DAY_MS),
      authorId: alice
    });

    // Merged inside the window: 2 days. Mean = 3 days.
    await seedPullRequest({
      number: 2,
      state: "MERGED",
      createdAt: new Date(NOW.getTime() - 5 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 3 * DAY_MS),
      mergedAt: new Date(NOW.getTime() - 3 * DAY_MS),
      authorId: alice
    });

    // Merged long before the window: excluded.
    await seedPullRequest({
      number: 3,
      state: "MERGED",
      createdAt: new Date(NOW.getTime() - 400 * DAY_MS),
      updatedAt: new Date(NOW.getTime() - 390 * DAY_MS),
      mergedAt: new Date(NOW.getTime() - 390 * DAY_MS),
      authorId: alice
    });

    const metrics = await calculate();

    assert.equal(metrics.avgPullRequestMergeCycleSeconds, (3 * DAY_MS) / 1_000);

    await destroyFixture(modules.prisma, fixture);
  });

  it("excludes bots from active contributors and buckets the distribution", async () => {
    const human = await createActor(910_601, "human");
    const bot = await createActor(910_602, "bot", "BOT");

    await modules.prisma.repositoryContributor.createMany({
      data: [
        {
          organizationId: fixture.organizationId,
          repositoryId: fixture.repositoryId,
          actorId: human,
          firstSeenAt: new Date(NOW.getTime() - 5 * DAY_MS),
          lastSeenAt: new Date(NOW.getTime() - 2 * DAY_MS),
          issuesOpened: 10,
          pullRequestsOpened: 6,
          reviewsSubmitted: 3,
          commentsCreated: 2,
          commitsAuthored: 1
        },
        {
          organizationId: fixture.organizationId,
          repositoryId: fixture.repositoryId,
          actorId: bot,
          firstSeenAt: new Date(NOW.getTime() - 5 * DAY_MS),
          lastSeenAt: new Date(NOW.getTime() - 1 * DAY_MS),
          issuesOpened: 99,
          pullRequestsOpened: 0,
          reviewsSubmitted: 0,
          commentsCreated: 0,
          commitsAuthored: 0
        }
      ]
    });

    const metrics = await calculate();

    assert.equal(metrics.activeContributors30d, 1, "the bot must not be counted");
    assert.equal(metrics.contributorActivityDistribution.total, 1);
    // 22 activities => `core` band (>= 20).
    assert.equal(metrics.contributorActivityDistribution.core, 1);

    await destroyFixture(modules.prisma, fixture);
  });

  it("persists one snapshot per repository, date and window", async () => {
    const snapshotDate = new Date("2026-06-30T00:00:00.000Z");

    const values = await calculate();

    await github.persistMetricSnapshot({
      client: modules.prisma,
      organizationId: fixture.organizationId,
      repositoryId: fixture.repositoryId,
      snapshotDate,
      window: "30d",
      values
    });

    // Recompute: must update, not duplicate.
    await github.persistMetricSnapshot({
      client: modules.prisma,
      organizationId: fixture.organizationId,
      repositoryId: fixture.repositoryId,
      snapshotDate: new Date("2026-06-30T18:00:00.000Z"),
      window: "30d",
      values
    });

    const snapshots = await modules.prisma.repositoryMetricSnapshot.findMany({
      where: { repositoryId: fixture.repositoryId, window: "30d" }
    });

    assert.equal(snapshots.length, 1, "same day must upsert, not insert");
    assert.equal(snapshots[0].snapshotDate.toISOString(), snapshotDate.toISOString());

    await destroyFixture(modules.prisma, fixture);
  });
});
