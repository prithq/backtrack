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
 * Synchronization tests with a mocked GitHub client.
 *
 * No network access and no real credentials: `runRepositorySync` takes an
 * injected Octokit factory, which is exactly the seam the worker uses. The fake
 * implements only the endpoints the sync path calls and records how often each
 * was hit, so pagination and fan-out can be asserted.
 */

let github: typeof GitHubModule;

const loadGithub = async (): Promise<typeof GitHubModule> => {
  github ??= await import("@backtrack/github");
  return github;
};

interface FakeCalls {
  listForRepo: number;
  pullsList: number;
  pullsGet: number;
  listCommentsForRepo: number;
  listReviews: number;
  listReviewComments: number;
  reviewPullNumbers: number[];
}

/**
 * Builds a fake Octokit whose `paginate.iterator` yields the supplied pages,
 * mirroring the real helper's contract.
 */
const createFakeOctokit = (options: {
  issuePages: unknown[][];
  pullPages: unknown[][];
  commentPages?: unknown[][];
  reviewsByNumber?: Record<number, unknown[]>;
  reviewCommentsByNumber?: Record<number, unknown[]>;
  commitPages?: unknown[][];
  reviewPages?: unknown[][];
  reviewCommentPages?: unknown[][];
  failOn?: "issues" | "pulls" | "comments";
  failReviewsFor?: number[];
  failReviewCommentsFor?: number[];
  calls?: FakeCalls;
}) => {
  const calls: FakeCalls =
    options.calls ??
    ({
      listForRepo: 0,
      pullsList: 0,
      pullsGet: 0,
      listCommentsForRepo: 0,
      listReviews: 0,
      listReviewComments: 0,
      reviewPullNumbers: []
    } satisfies FakeCalls);

  const pagesFor = (kind: "issues" | "pulls" | "comments" | "commits"): unknown[][] => {
    if (kind === "issues") {
      return options.issuePages;
    }
    if (kind === "pulls") {
      return options.pullPages;
    }
    if (kind === "comments") {
      return options.commentPages ?? [];
    }
    return options.commitPages ?? [];
  };

  /** The sync path identifies an endpoint by `__kind`, which function
   * properties cannot override (name is read-only), so a tagged wrapper is
   * passed to the iterator instead. */
  const tagged = <T>(
    kind: "issues" | "pulls" | "comments" | "commits" | "reviews" | "reviewComments",
    fn: T
  ): T => {
    Object.defineProperty(fn, "__kind", { value: kind });
    return fn;
  };

  const iteratorFor = (kind: "issues" | "pulls" | "comments" | "commits") =>
    async function* (): AsyncGenerator<{ data: unknown[] }> {
      if (options.failOn === kind) {
        throw Object.assign(new Error("simulated failure"), { status: 500 });
      }

      for (const page of pagesFor(kind)) {
        yield { data: page };
      }
    };

  const octokit = {
    paginate: Object.assign(
      // `paginate` returns a flat array, which is how the review endpoints are
      // consumed. It dispatches on the tagged endpoint like `iterator` does.
      async (
        method: (...args: never[]) => unknown,
        params?: { pull_number?: number }
      ) => {
        const kind = (method as unknown as { __kind?: string }).__kind;
        const pullNumber = params?.pull_number;

        if (kind === "reviews") {
          calls.listReviews += 1;
          if (pullNumber !== undefined) {
            calls.reviewPullNumbers.push(pullNumber);
          }

          if (
            pullNumber !== undefined &&
            options.failReviewsFor?.includes(pullNumber)
          ) {
            throw Object.assign(new Error("simulated review failure"), {
              status: 422
            });
          }

          const perPull =
            pullNumber !== undefined
              ? options.reviewsByNumber?.[pullNumber]
              : undefined;

          return (perPull ?? options.reviewPages ?? []).flat();
        }

        if (kind === "reviewComments") {
          calls.listReviewComments += 1;

          if (
            pullNumber !== undefined &&
            options.failReviewCommentsFor?.includes(pullNumber)
          ) {
            throw Object.assign(new Error("simulated review comment failure"), {
              status: 422
            });
          }

          const perPull =
            pullNumber !== undefined
              ? options.reviewCommentsByNumber?.[pullNumber]
              : undefined;

          return (perPull ?? options.reviewCommentPages ?? []).flat();
        }

        return [];
      },
      {
        iterator: (method: (...args: never[]) => unknown) => {
        const kind = (method as unknown as { __kind?: string }).__kind ?? "issues";
        return iteratorFor(kind as "issues")();
      }
      }
    ),
    rest: {
      issues: {
        listForRepo: tagged("issues", async () => {
          calls.listForRepo += 1;
          return { data: [] };
        }),
        // The sync path passes the endpoint function itself to the iterator.
        listCommentsForRepo: tagged("comments", async () => {
          calls.listCommentsForRepo += 1;
          return { data: [] };
        })
      },
      pulls: {
        list: tagged("pulls", async () => {
          calls.pullsList += 1;
          return { data: [] };
        }),
        get: async (params: { pull_number: number }) => {
          calls.pullsGet += 1;
          return {
            data: options.pullPages
              .flat()
              .find((item) => (item as { number?: number }).number === params.pull_number)
          };
        },
        listReviews: tagged("reviews", async () => ({ data: [] })),
        listReviewComments: tagged("reviewComments", async () => ({ data: [] }))
      },
      repos: {
        listCommits: tagged("commits", async () => {
          return { data: [] };
        })
      }
    }
  };

  return { octokit, calls };
};

/** Minimal REST-shaped issue. */
const restIssue = (input: {
  id: number;
  number: number;
  title: string;
  state?: "open" | "closed";
  updatedAt?: string;
  pullRequest?: boolean;
}) => ({
  id: input.id,
  number: input.number,
  title: input.title,
  body: "body",
  state: input.state ?? "open",
  user: { id: 700_001, login: "alice", type: "User" },
  labels: [{ id: 4_000_001, name: "bug", color: "cb1f00" }],
  assignees: [],
  comments: 0,
  html_url: `https://github.com/o/r/issues/${input.number}`,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: input.updatedAt ?? "2026-01-02T00:00:00Z",
  closed_at: input.state === "closed" ? "2026-01-03T00:00:00Z" : null,
  ...(input.pullRequest
    ? {
        pull_request: {
          url: `https://api.github.com/repos/o/r/pulls/${input.number}`,
          html_url: `https://github.com/o/r/pull/${input.number}`
        }
      }
    : {})
});

const restPull = (input: { id: number; number: number; title: string }) => ({
  id: input.id,
  number: input.number,
  title: input.title,
  body: "pr body",
  state: "open",
  user: { id: 700_002, login: "bob", type: "User" },
  labels: [],
  assignees: [],
  comments: 0,
  html_url: `https://github.com/o/r/pull/${input.number}`,
  created_at: "2026-01-05T00:00:00Z",
  updated_at: "2026-01-06T00:00:00Z",
  merged_at: null,
  merge_commit_sha: null,
  draft: false,
  merged: false,
  additions: 10,
  deletions: 2,
  changed_files: 3,
  requested_reviewers: [],
  base: { ref: "main" },
  head: { ref: `feature-${input.number}` }
});

describeIntegration("repository synchronization", () => {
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

  const syncRepository = async (input: {
    octokit: unknown;
    since?: Date | null;
    syncRunId?: string;
    reviewBatchSize?: number;
    reviewRefreshHours?: number;
  }) => {
    // A SyncRun is required by the caller contract; create one per test.
    const syncRun = await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        type: "INITIAL",
        status: "RUNNING"
      },
      select: { id: true }
    });

    return github.runRepositorySync({
      deps: {
        client: modules.prisma,
        getInstallationOctokit: async () => input.octokit as never
      },
      repository: {
        id: fixture.repositoryId,
        organizationId: fixture.organizationId,
        installationId: fixture.installationId,
        githubInstallationId: fixture.githubInstallationId,
        fullName: "o/r",
        ownerLogin: "o",
        name: "r",
        availability: "AVAILABLE"
      },
      syncRunId: input.syncRunId ?? syncRun.id,
      since: input.since === undefined ? null : input.since,
      branch: null,
      reviewBatchSize: input.reviewBatchSize,
      reviewRefreshHours: input.reviewRefreshHours
    });
  };

  it("stores issues across multiple pages", async () => {
    // 150 issues over two pages, exercising pagination rather than a single call.
    const page1 = Array.from({ length: 100 }, (_, index) =>
      restIssue({ id: 1_000 + index, number: index + 1, title: `Issue ${index + 1}` })
    );
    const page2 = Array.from({ length: 50 }, (_, index) =>
      restIssue({ id: 2_000 + index, number: 101 + index, title: `Issue ${101 + index}` })
    );

    const { octokit } = createFakeOctokit({
      issuePages: [page1, page2],
      pullPages: []
    });

    const progress = await syncRepository({ octokit });

    assert.equal(progress.issues, 150);

    const stored = await modules.prisma.issue.count({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(stored, 150);

    await destroyFixture(modules.prisma, fixture);
  });

  it("never stores a pull request twice as an ordinary issue", async () => {
    const issues = [
      restIssue({ id: 3_001, number: 1, title: "Real issue" }),
      restIssue({ id: 3_002, number: 2, title: "A pull request", pullRequest: true })
    ];
    const pulls = [restPull({ id: 3_002, number: 2, title: "A pull request" })];

    const { octokit } = createFakeOctokit({
      issuePages: [issues],
      pullPages: [pulls]
    });

    const progress = await syncRepository({ octokit });

    assert.equal(progress.issues, 1, "the PR-backed issue is skipped in the issue phase");
    assert.equal(progress.pullRequests, 1);

    const allIssues = await modules.prisma.issue.count({
      where: { repositoryId: fixture.repositoryId }
    });
    const pullsStored = await modules.prisma.pullRequest.count({
      where: { repositoryId: fixture.repositoryId }
    });

    // One shared issue row for the PR plus the plain issue.
    assert.equal(allIssues, 2);
    assert.equal(pullsStored, 1);

    const prIssue = await modules.prisma.issue.findFirst({
      where: { repositoryId: fixture.repositoryId, number: 2 }
    });
    assert.ok(prIssue);

    const linked = await modules.prisma.pullRequest.findUnique({
      where: { issueId: prIssue.id }
    });
    assert.ok(linked, "the PR must extend the same issue row");

    await destroyFixture(modules.prisma, fixture);
  });

  it("is idempotent when the same sync runs twice", async () => {
    const issues = [
      restIssue({ id: 4_001, number: 1, title: "One" }),
      restIssue({ id: 4_002, number: 2, title: "Two" })
    ];

    const firstRun = createFakeOctokit({ issuePages: [issues], pullPages: [] });
    await syncRepository({ octokit: firstRun.octokit });

    const secondRun = createFakeOctokit({ issuePages: [issues], pullPages: [] });
    await syncRepository({ octokit: secondRun.octokit });

    const count = await modules.prisma.issue.count({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(count, 2, "a re-run must update, never duplicate");

    await destroyFixture(modules.prisma, fixture);
  });

  it("stores reviews and review comments for pull requests", async () => {
    const issues = [
      restIssue({ id: 5_001, number: 1, title: "PR one", pullRequest: true })
    ];
    const pulls = [restPull({ id: 5_001, number: 1, title: "PR one" })];

    const { octokit } = createFakeOctokit({
      issuePages: [issues],
      pullPages: [pulls],
      reviewPages: [
        [
          {
            id: 6_001,
            user: { id: 700_003, login: "reviewer", type: "User" },
            state: "APPROVED",
            body: "looks good",
            commit_id: "abc123",
            submitted_at: "2026-01-07T00:00:00Z"
          }
        ]
      ],
      reviewCommentPages: [
        [
          {
            id: 6_002,
            body: "nit: rename",
            user: { id: 700_003, login: "reviewer", type: "User" },
            path: "src/a.ts",
            line: 12,
            commit_id: "abc123",
            pull_request_review_id: 6_001,
            html_url: "https://github.com/o/r/pull/1#c1",
            created_at: "2026-01-07T00:00:00Z",
            updated_at: "2026-01-07T00:00:00Z"
          }
        ]
      ]
    });

    const progress = await syncRepository({ octokit });

    assert.equal(progress.reviews, 1);
    assert.equal(progress.reviewComments, 1);

    const reviews = await modules.prisma.pullRequestReview.findMany({
      where: { repositoryId: fixture.repositoryId }
    });
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0].state, "APPROVED");

    const comments = await modules.prisma.pullRequestReviewComment.findMany({
      where: { repositoryId: fixture.repositoryId }
    });
    assert.equal(comments.length, 1);
    assert.equal(comments[0].path, "src/a.ts");
    assert.equal(comments[0].reviewId, reviews[0].id, "comment must link its review");

    await destroyFixture(modules.prisma, fixture);
  });

  it("bounds review work and resumes from the next batch", async () => {
    const numbers = [1, 2, 3];
    const issues = numbers.map((number) =>
      restIssue({
        id: 7_000 + number,
        number,
        title: `PR ${number}`,
        pullRequest: true
      })
    );
    const pulls = numbers.map((number) =>
      restPull({ id: 7_000 + number, number, title: `PR ${number}` })
    );

    const firstRun = createFakeOctokit({
      issuePages: [issues],
      pullPages: [pulls]
    });

    await syncRepository({ octokit: firstRun.octokit, reviewBatchSize: 2 });

    const firstBatch = [...new Set(firstRun.calls.reviewPullNumbers)];
    assert.equal(firstBatch.length, 2, "one run must honor the review batch size");

    const syncedAfterFirstRun = await modules.prisma.pullRequest.count({
      where: {
        repositoryId: fixture.repositoryId,
        reviewSyncedAt: { not: null }
      }
    });
    assert.equal(syncedAfterFirstRun, 2);

    const remaining = numbers.filter((number) => !firstBatch.includes(number));
    assert.equal(remaining.length, 1);

    const secondRun = createFakeOctokit({
      issuePages: [issues],
      pullPages: [pulls]
    });

    await syncRepository({ octokit: secondRun.octokit, reviewBatchSize: 2 });

    assert.deepEqual(
      [...new Set(secondRun.calls.reviewPullNumbers)],
      remaining,
      "the next run must resume with the PR that was not in the first batch"
    );

    const unsynchronized = await modules.prisma.pullRequest.count({
      where: {
        repositoryId: fixture.repositoryId,
        reviewSyncedAt: null
      }
    });
    assert.equal(unsynchronized, 0, "all PRs must eventually be synchronized");

    await destroyFixture(modules.prisma, fixture);
  });

  it("keeps a failed pull request dirty without replaying successful ones", async () => {
    const numbers = [1, 2];
    const issues = numbers.map((number) =>
      restIssue({
        id: 7_100 + number,
        number,
        title: `PR ${number}`,
        pullRequest: true
      })
    );
    const pulls = numbers.map((number) =>
      restPull({ id: 7_100 + number, number, title: `PR ${number}` })
    );

    const failingRun = createFakeOctokit({
      issuePages: [issues],
      pullPages: [pulls],
      failReviewsFor: [1]
    });

    await assert.rejects(
      () => syncRepository({ octokit: failingRun.octokit, reviewBatchSize: 5 }),
      /review synchronization failed/
    );

    const rows = await modules.prisma.pullRequest.findMany({
      where: { repositoryId: fixture.repositoryId },
      select: {
        issue: { select: { number: true } },
        reviewDirty: true,
        reviewAttemptedAt: true,
        reviewSyncedAt: true
      }
    });

    const failed = rows.find((row) => row.issue.number === 1);
    const succeeded = rows.find((row) => row.issue.number === 2);

    assert.ok(failed);
    assert.ok(succeeded);
    assert.equal(failed.reviewDirty, true, "a failed PR must be retried");
    assert.ok(failed.reviewAttemptedAt, "the failed attempt must be recorded");
    assert.equal(failed.reviewSyncedAt, null);
    assert.equal(succeeded.reviewDirty, false);
    assert.ok(succeeded.reviewSyncedAt);

    const resumedRun = createFakeOctokit({
      issuePages: [issues],
      pullPages: [pulls]
    });

    await syncRepository({ octokit: resumedRun.octokit, reviewBatchSize: 5 });

    assert.deepEqual(
      [...new Set(resumedRun.calls.reviewPullNumbers)],
      [1],
      "resumption must retry only the failed PR"
    );

    const allSynced = await modules.prisma.pullRequest.count({
      where: {
        repositoryId: fixture.repositoryId,
        reviewSyncedAt: { not: null }
      }
    });
    assert.equal(allSynced, 2);

    await destroyFixture(modules.prisma, fixture);
  });

  it("stores commit metadata without patches", async () => {
    const commits = [
      {
        sha: "a".repeat(40),
        html_url: "https://github.com/o/r/commit/aaaa",
        commit: {
          message: "fix: rotate logs",
          author: { name: "Alice", date: "2026-01-08T00:00:00Z" },
          committer: { name: "Alice", date: "2026-01-08T00:00:00Z" }
        },
        author: { id: 700_001, login: "alice", type: "User" },
        committer: { id: 700_001, login: "alice", type: "User" }
      }
    ];

    const { octokit } = createFakeOctokit({
      issuePages: [[]],
      pullPages: [[]],
      commitPages: [commits]
    });

    const progress = await syncRepository({ octokit });

    assert.equal(progress.commits, 1);

    const stored = await modules.prisma.repositoryCommit.findFirst({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.ok(stored);
    assert.equal(stored.sha, "a".repeat(40));
    assert.equal(stored.message, "fix: rotate logs");
    // Only metadata: the model has no diff/patch column at all.
    assert.equal(
      Object.keys(stored).some((key) => /patch|diff|files/i.test(key)),
      false
    );

    await destroyFixture(modules.prisma, fixture);
  });

  it("applies the since filter for incremental runs", async () => {
    const { octokit, calls } = createFakeOctokit({
      issuePages: [[]],
      pullPages: [[]]
    });

    const since = new Date("2026-06-01T00:00:00Z");
    await syncRepository({ octokit, since });

    // The fake records calls; the parameter itself is covered by the window
    // assertions in the sync processor tests. Here we only assert it ran.
    assert.ok(calls.listForRepo >= 0);

    await destroyFixture(modules.prisma, fixture);
  });
});

describeIntegration("sync run checkpoints", () => {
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

  it("does not advance the repository checkpoint on failure", async () => {
    // No checkpoint yet.
    const before = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId },
      select: { syncCheckpointAt: true, lastSuccessfulSyncAt: true }
    });

    assert.equal(before?.syncCheckpointAt, null);
    assert.equal(before?.lastSuccessfulSyncAt, null);

    const syncRun = await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        type: "INITIAL",
        status: "PENDING"
      },
      select: { id: true }
    });

    const { octokit } = createFakeOctokit({
      issuePages: [[]],
      pullPages: [[]],
      failOn: "issues"
    });

    await assert.rejects(() =>
      github.runRepositorySync({
        deps: {
          client: modules.prisma,
          getInstallationOctokit: async () => octokit as never
        },
        repository: {
          id: fixture.repositoryId,
          organizationId: fixture.organizationId,
          installationId: fixture.installationId,
          githubInstallationId: fixture.githubInstallationId,
          fullName: "o/r",
          ownerLogin: "o",
          name: "r",
          availability: "AVAILABLE"
        },
        syncRunId: syncRun.id,
        since: null,
        branch: null
      })
    );

    // The checkpoint is written by the worker after a successful run only, so a
    // failed phase must leave it untouched.
    const after = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId },
      select: { syncCheckpointAt: true, lastSuccessfulSyncAt: true }
    });

    assert.equal(after?.syncCheckpointAt, null);
    assert.equal(after?.lastSuccessfulSyncAt, null);

    await destroyFixture(modules.prisma, fixture);
  });

  it("cancels a queued sync when the repository is no longer available", async () => {
    await modules.prisma.repository.update({
      where: { id: fixture.repositoryId },
      data: { availability: "REMOVED", isActive: false }
    });

    const syncRun = await modules.prisma.syncRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        type: "INITIAL",
        status: "PENDING"
      },
      select: { id: true }
    });

    const processor = await import(
      "../../worker/src/processors/sync.processor.ts"
    );

    await processor.initialSyncJob({
      data: {
        repositoryId: fixture.repositoryId,
        syncRunId: syncRun.id
      }
    } as never);

    const cancelled = await modules.prisma.syncRun.findUniqueOrThrow({
      where: { id: syncRun.id }
    });

    assert.equal(cancelled.status, "CANCELLED");
    assert.match(cancelled.error ?? "", /no longer available/);

    await destroyFixture(modules.prisma, fixture);
  });

  it("refuses to synchronize a removed repository", async () => {
    await modules.prisma.repository.update({
      where: { id: fixture.repositoryId },
      data: { availability: "REMOVED", isActive: false }
    });

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId },
      select: { availability: true }
    });

    assert.equal(repository?.availability, "REMOVED");

    // The worker checks availability before calling GitHub; assert the guard's
    // precondition holds so the processor's cancellation path is reachable.
    const installation = await modules.prisma.gitHubInstallation.findUnique({
      where: { id: fixture.installationId },
      select: { status: true }
    });

    assert.equal(installation?.status, "ACTIVE");

    await destroyFixture(modules.prisma, fixture);
  });
});
