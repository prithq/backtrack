import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { z } from "zod";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  loadModules,
  verifiedInstallation,
  uniqueEmail,
  uniqueId,
  uniqueSlug,
  type TestModules
} from "./helpers.js";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

const DAY = 86_400_000;

interface RunningApi {
  baseUrl: string;
  close: () => Promise<void>;
}

interface Session {
  cookie: string;
  userId: string;
}

const startApi = async (modules: TestModules): Promise<RunningApi> => {
  const server: Server = await new Promise((resolve) => {
    const instance = modules.app.listen(0, () => resolve(instance));
  });
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      })
  };
};

const signUp = async (baseUrl: string): Promise<Session> => {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uniqueEmail(),
      password: "SuperSecret123!",
      name: "Intelligence Tester"
    })
  });

  assert.equal(response.status, 200, await response.clone().text());
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const body = (await response.json()) as { user: { id: string } };

  return { cookie, userId: body.user.id };
};

describeIntegration("maintenance intelligence api", () => {
  let modules: TestModules;
  let api: RunningApi;
  let session: Session;
  let organizationId: string;
  let installationId: string;
  let repositoryId: string;

  const get = (path: string, cookie = session.cookie) =>
    fetch(`${api.baseUrl}${path}`, { headers: { Cookie: cookie } });

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    api = await startApi(modules);
    session = await signUp(api.baseUrl);

    const workspace = await fetch(`${api.baseUrl}/api/v1/workspaces`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: session.cookie
      },
      body: JSON.stringify({ name: "Intelligence", slug: uniqueSlug("intel") })
    });

    assert.equal(workspace.status, 201, await workspace.clone().text());
    organizationId = ((await workspace.json()) as { data: { id: string } }).data.id;

    installationId = uniqueId("inst");
    await modules.prisma.gitHubInstallation.create({
      data: {
        id: installationId,
        githubInstallationId: BigInt(Date.now() * 1_000),
        organizationId,
        accountLogin: "intel-org",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(session.userId)
      }
    });

    const repository = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + 1),
        installationId,
        organizationId,
        name: "intel-repo",
        fullName: "intel-org/intel-repo",
        ownerLogin: "intel-org",
        defaultBranch: "main",
        htmlUrl: "https://github.com/intel-org/intel-repo",
        isActive: true,
        availability: "AVAILABLE",
        lastSyncedAt: new Date(),
        lastSuccessfulSyncAt: new Date()
      }
    });

    repositoryId = repository.id;
  });

  after(async () => {
    await api.close();
    await modules.prisma.organization.deleteMany({ where: { id: organizationId } });
    await modules.prisma.user.deleteMany({ where: { id: session.userId } });
  });

  const createSnapshot = async (input: {
    daysAgo?: number;
    openIssues?: number;
    unassignedOpenIssues?: number;
    staleOpenIssues?: number;
    openPullRequests?: number;
    avgReview?: number | null;
  }) => {
    const date = new Date(Date.now() - (input.daysAgo ?? 0) * DAY);
    const snapshotDate = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
    );

    return modules.prisma.repositoryMetricSnapshot.create({
      data: {
        organizationId,
        repositoryId,
        snapshotDate,
        window: "30d",
        openIssues: input.openIssues ?? 100,
        closedIssuesInPeriod: 10,
        staleOpenIssues: input.staleOpenIssues ?? 20,
        unassignedOpenIssues: input.unassignedOpenIssues ?? 25,
        openPullRequests: input.openPullRequests ?? 8,
        draftPullRequests: 1,
        staleOpenPullRequests: 2,
        avgIssueFirstResponseSeconds: 129_600,
        avgPullRequestFirstReviewSeconds:
          input.avgReview === undefined ? 86_400 : input.avgReview,
        avgPullRequestMergeCycleSeconds: 259_200,
        activeContributors30d: 8,
        calculatedAt: new Date()
      }
    });
  };

  it("limits repository responses to the workspace metadata contract", async () => {
    const path = `/api/v1/workspaces/${organizationId}/repositories`;
    const keys = [
      "id",
      "githubRepositoryId",
      "installationId",
      "organizationId",
      "name",
      "fullName",
      "ownerLogin",
      "defaultBranch",
      "isPrivate",
      "isArchived",
      "htmlUrl",
      "isActive",
      "availability",
      "availableAt",
      "removedAt",
      "wasActiveBeforeRemoval",
      "lastSyncedAt",
      "lastSuccessfulSyncAt",
      "syncCheckpointAt",
      "reconcileAttemptedAt",
      "createdAt",
      "updatedAt",
    ].sort();

    for (const endpoint of [path, `${path}/${repositoryId}`]) {
      const response = await get(endpoint);
      assert.equal(response.status, 200);
      const body: unknown = await response.json();
      assert.ok(body && typeof body === "object" && "data" in body);
      const row: unknown = endpoint === path && Array.isArray(body.data) ? body.data[0] : body.data;
      assert.ok(row && typeof row === "object" && "id" in row);
      assert.equal(row.id, repositoryId);
      assert.deepEqual(Object.keys(row).sort(), keys);
    }
  });

  it("returns an explicit empty health response before any snapshot", async () => {
    const response = await get(
      `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/health?window=30d`
    );
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      success: boolean;
      data: {
        status: string;
        latest: unknown;
        history: unknown[];
        metadata: { version: string };
        warnings: { code: string }[];
      };
    };

    assert.equal(body.success, true);
    assert.equal(body.data.status, "empty");
    assert.equal(body.data.latest, null);
    assert.deepEqual(body.data.history, []);
    assert.equal(body.data.metadata.version, "maintenance-index/v1");
    assert.ok(body.data.warnings.some((warning) => warning.code === "NO_SNAPSHOT"));
  });

  it("returns the weighted score, evidence, and history from snapshots", async () => {
    await createSnapshot({ daysAgo: 1, openIssues: 80 });
    await createSnapshot({ daysAgo: 0 });

    const response = await get(
      `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/health?window=30d`
    );
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      data: {
        status: string;
        latest: {
          score: number;
          label: string;
          confidence: number;
          evidence: { openIssues: number; unassignedOpenIssues: number };
          components: { key: string; score: number | null }[];
        };
        history: { date: string; score: number }[];
      };
    };

    assert.equal(body.data.status, "ready");
    assert.equal(body.data.latest.score, 63);
    assert.equal(body.data.latest.label, "Steady");
    assert.equal(body.data.latest.confidence, 100);
    assert.equal(body.data.latest.evidence.openIssues, 100);
    assert.equal(body.data.latest.evidence.unassignedOpenIssues, 25);
    assert.equal(body.data.history.length, 2);
    assert.ok(body.data.history[0]!.date < body.data.history[1]!.date);
  });

  it("marks a stale snapshot explicitly without hiding the score", async () => {
    await modules.prisma.repositoryMetricSnapshot.deleteMany({
      where: { repositoryId, window: "30d" }
    });
    await createSnapshot({ daysAgo: 5 });

    const response = await get(
      `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/health`
    );
    const body = (await response.json()) as {
      data: { status: string; latest: { score: number } | null; warnings: { code: string }[] };
    };

    assert.equal(body.data.status, "stale");
    assert.ok(body.data.latest);
    assert.ok(
      body.data.warnings.some((warning) => warning.code === "STALE_SNAPSHOT")
    );
  });

  it("renormalises and marks partial data when a latency sample is missing", async () => {
    await modules.prisma.repositoryMetricSnapshot.deleteMany({
      where: { repositoryId, window: "30d" }
    });
    await createSnapshot({ avgReview: null });

    const response = await get(
      `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/health`
    );
    const body = (await response.json()) as {
      data: {
        status: string;
        latest: { confidence: number; score: number };
        dataQuality: { missingSignals: string[] };
        warnings: { code: string }[];
      };
    };

    assert.equal(body.data.status, "partial");
    assert.equal(body.data.latest.confidence, 80);
    assert.equal(body.data.latest.score, 67);
    assert.deepEqual(body.data.dataQuality.missingSignals, ["review"]);
    assert.ok(body.data.warnings.some((warning) => warning.code === "PARTIAL_SIGNALS"));
  });

  it("returns a workspace summary without one query per repository", async () => {
    const response = await get(`/api/v1/workspaces/${organizationId}/health`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      data: {
        status: string;
        summary: { totalRepositories: number; scoredRepositories: number; medianScore: number };
        repositories: { repository: { id: string }; status: string }[];
      };
    };

    assert.equal(body.data.summary.totalRepositories, 1);
    assert.equal(body.data.summary.scoredRepositories, 1);
    assert.equal(body.data.summary.medianScore, 67);
    assert.equal(body.data.repositories[0]!.repository.id, repositoryId);
  });

  it("builds and bounds the attention ledger with structured reasons", async () => {
    const actor = await modules.prisma.gitHubActor.create({
      data: {
        githubId: BigInt(Date.now() * 1_000 + 10),
        login: "maintainer"
      }
    });
    const label = await modules.prisma.repositoryLabel.create({
      data: {
        organizationId,
        repositoryId,
        githubLabelId: BigInt(Date.now() * 1_000 + 11),
        name: "security",
        color: "d73a4a"
      }
    });

    const securityIssue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 12),
        number: 101,
        title: "Security issue",
        state: "OPEN",
        htmlUrl: "https://github.com/intel-org/intel-repo/issues/101",
        remoteCreatedAt: new Date(Date.now() - 20 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 5 * DAY)
      }
    });

    await modules.prisma.issueLabel.create({
      data: { issueId: securityIssue.id, labelId: label.id }
    });

    const assignedIssue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 13),
        number: 102,
        title: "Assigned issue",
        state: "OPEN",
        htmlUrl: "https://github.com/intel-org/intel-repo/issues/102",
        remoteCreatedAt: new Date(Date.now() - 20 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 1 * DAY)
      }
    });
    await modules.prisma.issueAssignee.create({
      data: { issueId: assignedIssue.id, actorId: actor.id }
    });

    await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 16),
        number: 103,
        title: "Unassigned for two weeks",
        state: "OPEN",
        htmlUrl: "https://github.com/intel-org/intel-repo/issues/103",
        remoteCreatedAt: new Date(Date.now() - 16 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 1 * DAY)
      }
    });

    const pullIssue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 14),
        number: 201,
        title: "Waiting pull",
        state: "OPEN",
        htmlUrl: "https://github.com/intel-org/intel-repo/pull/201",
        remoteCreatedAt: new Date(Date.now() - 15 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 2 * DAY)
      }
    });
    await modules.prisma.pullRequest.create({
      data: {
        issueId: pullIssue.id,
        organizationId,
        repositoryId,
        githubPullRequestId: BigInt(Date.now() * 1_000 + 15),
        state: "OPEN",
        draft: false,
        baseRef: "main",
        headRef: "feat",
        htmlUrl: "https://github.com/intel-org/intel-repo/pull/201",
        remoteCreatedAt: new Date(Date.now() - 15 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 2 * DAY)
      }
    });

    const response = await get(
      `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/attention?limit=2`
    );
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      data: {
        items: {
          kind: string;
          severity: string;
          reason: { code: string; message: string };
          matchedRules: string[];
        }[];
        summary: { total: number; returned: number };
        scan: { issuesScanned: number; pullsScanned: number };
      };
    };

    assert.equal(body.data.summary.total, 3);
    assert.equal(body.data.summary.returned, 2);
    assert.equal(body.data.items.length, 2);
    assert.equal(body.data.scan.issuesScanned, 3);
    assert.equal(body.data.scan.pullsScanned, 1);

    const security = body.data.items.find((item) => item.reason.code === "security_label");
    assert.ok(security);
    assert.equal(security?.severity, "now");
    assert.match(security?.reason.message ?? "", /Security label/);
    assert.ok(security?.matchedRules.includes("unassigned"));

    const waiting = body.data.items.find((item) => item.kind === "pull");
    assert.ok(waiting);
    assert.equal(waiting?.reason.code, "waiting_review");
  });

  it("returns workspace attention and calculation metadata", async () => {
    const attention = await get(`/api/v1/workspaces/${organizationId}/attention`);
    assert.equal(attention.status, 200);
    const attentionBody = (await attention.json()) as {
      data: { summary: { total: number }; rules: { code: string }[] };
    };
    assert.ok(attentionBody.data.summary.total >= 3);
    assert.ok(
      attentionBody.data.rules.some((rule) => rule.code === "security_label")
    );

    const metadata = await get(
      `/api/v1/workspaces/${organizationId}/intelligence/metadata`
    );
    assert.equal(metadata.status, 200);
    const metadataBody = (await metadata.json()) as {
      data: {
        health: { weights: { weightBasisPoints: number }[] };
        attention: { rules: { code: string }[] };
      };
    };
    assert.equal(
      metadataBody.data.health.weights.reduce(
        (sum, entry) => sum + entry.weightBasisPoints,
        0
      ),
      10_000
    );
    assert.ok(metadataBody.data.attention.rules.length >= 5);
  });

  it("marks a suspended repository stale without discarding its score", async () => {
    await modules.prisma.repository.update({
      where: { id: repositoryId },
      data: { availability: "SUSPENDED" }
    });

    try {
      const response = await get(
        `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/health`
      );
      assert.equal(response.status, 200);
      const body = (await response.json()) as {
        data: {
          status: string;
          latest: { score: number } | null;
          repository: { state: string };
          warnings: { code: string }[];
        };
      };

      assert.equal(body.data.status, "stale");
      assert.equal(body.data.repository.state, "paused");
      assert.ok(body.data.latest);
      assert.ok(
        body.data.warnings.some((warning) => warning.code === "REPOSITORY_PAUSED")
      );
    } finally {
      await modules.prisma.repository.update({
        where: { id: repositoryId },
        data: { availability: "AVAILABLE" }
      });
    }
  });

  it("reports installation reconciliation state without changing rows", async () => {
    const response = await get(
      `/api/v1/workspaces/${organizationId}/github/installations/${installationId}/reconciliation`
    );
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      data: {
        installation: { id: string };
        summary: {
          repositories: number;
          active: number;
          metadataStale: number;
          initialSyncIncomplete: number;
        };
        recommendedAction: string;
        repositories: { id: string; initialSyncIncomplete: boolean }[];
      };
    };

    assert.equal(body.data.installation.id, installationId);
    assert.equal(body.data.summary.repositories, 1);
    assert.equal(body.data.summary.active, 1);
    assert.equal(body.data.summary.initialSyncIncomplete, 0);
    assert.equal(body.data.repositories[0]!.id, repositoryId);
    assert.equal(body.data.repositories[0]!.initialSyncIncomplete, false);
    assert.ok(["none", "reconcile", "sync"].includes(body.data.recommendedAction));
  });

  it("enforces authentication, membership, validation, and repository scope", async () => {
    const unauthenticated = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${organizationId}/health`
    );
    assert.equal(unauthenticated.status, 401);

    const invalidWindow = await get(
      `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/health?window=1y`
    );
    assert.equal(invalidWindow.status, 400);

    const invalidLimit = await get(
      `/api/v1/workspaces/${organizationId}/attention?limit=999`
    );
    assert.equal(invalidLimit.status, 400);

    const missingRepository = await get(
      `/api/v1/workspaces/${organizationId}/repositories/does-not-exist/health`
    );
    assert.equal(missingRepository.status, 404);

    const outsider = await signUp(api.baseUrl);
    try {
      const forbidden = await get(
        `/api/v1/workspaces/${organizationId}/health`,
        outsider.cookie
      );
      assert.equal(forbidden.status, 403);
    } finally {
      await modules.prisma.user.deleteMany({ where: { id: outsider.userId } });
    }
  });

  it("pages by event time even when an older issue closes or a long-running pull merges", async (t) => {
    const since = new Date(Date.now() + DAY);
    const closed = new Date(since.getTime() + DAY);
    const merged = new Date(closed.getTime() + DAY);
    const author = await modules.prisma.gitHubActor.create({
      data: { githubId: BigInt(Date.now()) * 1000n + 303n, login: "sample-author" }
    });
    t.after(async () => {
      await modules.prisma.gitHubActor.delete({ where: { id: author.id } });
    });
    const common = {
      authorId: author.id,
      organizationId,
      repositoryId,
      remoteCreatedAt: new Date(since.getTime() - 90 * DAY),
      remoteUpdatedAt: closed,
      htmlUrl: "https://example.test/activity"
    };
    for (const number of [301, 302, 303]) {
      const issue = await modules.prisma.issue.create({
        data: {
          ...common,
          githubIssueId: BigInt(number),
          title: "Activity sample",
          number,
          state: "CLOSED",
          remoteClosedAt: number === 303 ? merged : closed
        }
      });
      if (number === 303) {
        const pull = await modules.prisma.pullRequest.create({
          data: {
            ...common,
            issueId: issue.id,
            githubPullRequestId: 303n,
            baseRef: "main",
            headRef: "activity",
            state: "MERGED",
            merged: true,
            mergedAt: merged,
            remoteUpdatedAt: merged
          }
        });
        await modules.prisma.pullRequestReview.create({
          data: {
            organizationId, repositoryId, pullRequestId: pull.id,
            githubReviewId: 304n, state: "PENDING", submittedAt: null
          }
        });
      }
    }

    const page = async (kind: string, offset = 0) => {
      const query = new URLSearchParams({
        since: since.toISOString(), kind, limit: "1", offset: String(offset)
      });
      const response = await get(
        `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/activity?${query}`
      );
      assert.equal(response.status, 200);
      return z.object({
        data: z.object({
          total: z.number(),
          hasMore: z.boolean(),
          items: z.array(z.object({
            kind: z.string(), actorLogin: z.string().nullable(), subject: z.object({ number: z.number() })
          }))
        })
      }).parse(await response.json()).data;
    };

    const first = await page("all");
    assert.equal(first.total, 3);
    assert.equal(first.hasMore, true);
    assert.equal(first.items[0]?.kind, "pull_request_merged");
    assert.equal(first.items[0]?.actorLogin, null);
    assert.equal((await page("issue_opened")).total, 0);
    const reviews = await get(
      `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/activity?kind=review`
    );
    assert.equal(reviews.status, 200);
    assert.equal(z.object({ data: z.object({ total: z.number() }) }).parse(await reviews.json()).data.total, 0);
    const a = await page("issue_closed");
    const b = await page("issue_closed", 1);
    assert.equal(a.total, 2);
    assert.equal(a.items[0]?.actorLogin, null);
    assert.equal(a.hasMore, true);
    assert.equal(b.hasMore, false);
    assert.deepEqual([a.items[0]?.subject.number, b.items[0]?.subject.number].sort(), [301, 302]);
  });
});
