import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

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

interface Session {
  cookie: string;
  userId: string;
}

interface RunningApi {
  baseUrl: string;
  close: () => Promise<void>;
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

const signUp = async (baseUrl: string, label: string): Promise<Session> => {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uniqueEmail(),
      password: "SuperSecret123!",
      name: label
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

type IntelligenceBody = {
  data: {
    version: string;
    item: { id: string; kind: string; number: number; repository: { fullName: string } };
    quality: {
      status: string;
      issueType: string;
      findings: {
        code: string;
        status: string;
        reconsidered: boolean;
        evidenceSignature: string;
      }[];
      dismissedCount: number;
    };
    relationships: {
      key: string;
      type: string;
      status: string;
      evidenceSignature: string;
      candidate: { id: string; number: number };
    }[];
    staleness: {
      state: string;
      override: { note: string | null } | null;
      confidence: string;
      evidence: { label: string }[];
    };
    contributor: {
      isFirstTimeContributor: boolean | null;
      priorContributions: number | null;
      awaitingFirstResponse: boolean | null;
    };
    review: {
      requestedReviewers: string[];
      reviewState: string;
      firstReviewDays: number | null;
    };
  };
};

type InboxBody = {
  data: {
    items: {
      id: string;
      number: number;
      signals: { kind: string; label: string; confidence: string }[];
    }[];
  };
};

type InsightsBody = {
  data: {
    insights: {
      type: string;
      count: number;
      confidence: string;
      evidence: { label: string; detail: string }[];
    }[];
    scanned: { openIssues: number; openPullRequests: number; truncated: boolean };
  };
};

describeIntegration("evidence-based maintenance intelligence api", () => {
  let modules: TestModules;
  let api: RunningApi;
  let owner: Session;
  let member: Session;
  let outsider: Session;
  let organizationId: string;
  let outsiderOrganizationId: string;
  let repositoryId: string;
  let outsiderRepositoryId: string;
  let issue1: { id: string; number: number };
  let issue2: { id: string; number: number };
  let issue6: { id: string; number: number };
  let pull3: { id: string; number: number };
  let pull5: { id: string; number: number };
  let outsiderIssue: { id: string; number: number };

  const headers = (session: Session, key?: string) => ({
    "Content-Type": "application/json",
    Cookie: session.cookie,
    ...(key ? { "Idempotency-Key": key } : {})
  });

  const get = (path: string, session = owner) =>
    fetch(`${api.baseUrl}${path}`, { headers: { Cookie: session.cookie } });

  const post = (path: string, body: unknown, session = owner, key?: string) =>
    fetch(`${api.baseUrl}${path}`, {
      method: "POST",
      headers: headers(session, key),
      body: JSON.stringify(body)
    });

  const itemPath = (id: string) =>
    `/api/v1/workspaces/${organizationId}/intelligence/items/${id}`;

  const json = async <T>(response: Response): Promise<T> =>
    ((await response.json()) as { data: T }).data;

  const createWorkspace = async (session: Session, prefix: string) => {
    const response = await post(
      "/api/v1/workspaces",
      { name: prefix, slug: uniqueSlug(prefix) },
      session
    );
    assert.equal(response.status, 201, await response.clone().text());
    return (await json<{ id: string }>(response)).id;
  };

  let sequence = 0;

  const createIssue = async (input: {
    repositoryId: string;
    number: number;
    title: string;
    body: string;
    authorId: string;
    ageDays: number;
    updatedDaysAgo: number;
    label?: string;
    organization?: string;
  }) => {
    sequence += 1;
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId: input.organization ?? organizationId,
        repositoryId: input.repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + sequence),
        number: input.number,
        title: input.title,
        body: input.body,
        state: "OPEN",
        authorId: input.authorId,
        htmlUrl: `https://github.com/inbox-org/core/issues/${input.number}`,
        remoteCreatedAt: new Date(Date.now() - input.ageDays * DAY),
        remoteUpdatedAt: new Date(Date.now() - input.updatedDaysAgo * DAY)
      },
      select: { id: true, number: true }
    });

    if (input.label) {
      const label = await modules.prisma.repositoryLabel.create({
        data: {
          organizationId: input.organization ?? organizationId,
          repositoryId: input.repositoryId,
          githubLabelId: BigInt(Date.now() * 1_000 + sequence + 50_000),
          name: input.label,
          color: "d73a4a"
        }
      });
      await modules.prisma.issueLabel.create({
        data: { issueId: issue.id, labelId: label.id }
      });
    }

    return issue;
  };

  const createPull = async (input: {
    repositoryId: string;
    number: number;
    title: string;
    body: string;
    authorId: string;
    ageDays: number;
    updatedDaysAgo: number;
    reviewers: string[];
    reviewState?: "CHANGES_REQUESTED";
    reviewDaysAgo?: number;
    reviewAuthorId?: string;
  }) => {
    sequence += 1;
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId: input.repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + sequence + 100_000),
        number: input.number,
        title: input.title,
        body: input.body,
        state: "OPEN",
        authorId: input.authorId,
        htmlUrl: `https://github.com/inbox-org/core/pull/${input.number}`,
        remoteCreatedAt: new Date(Date.now() - input.ageDays * DAY),
        remoteUpdatedAt: new Date(Date.now() - input.updatedDaysAgo * DAY)
      },
      select: { id: true, number: true }
    });

    const pull = await modules.prisma.pullRequest.create({
      data: {
        issueId: issue.id,
        organizationId,
        repositoryId: input.repositoryId,
        githubPullRequestId: BigInt(Date.now() * 1_000 + sequence + 200_000),
        state: "OPEN",
        draft: false,
        baseRef: "main",
        headRef: `feature-${input.number}`,
        htmlUrl: `https://github.com/inbox-org/core/pull/${input.number}`,
        remoteCreatedAt: new Date(Date.now() - input.ageDays * DAY),
        remoteUpdatedAt: new Date(Date.now() - input.updatedDaysAgo * DAY)
      },
      select: { id: true }
    });

    for (const [index, login] of input.reviewers.entries()) {
      const reviewer = await modules.prisma.gitHubActor.upsert({
        where: { githubId: BigInt(9_000 + login.length + index) },
        update: { login },
        create: { githubId: BigInt(9_000 + login.length + index), login }
      });
      await modules.prisma.pullRequestRequestedReviewer.create({
        data: { pullRequestId: pull.id, actorId: reviewer.id }
      });
    }

    if (input.reviewState && input.reviewAuthorId) {
      await modules.prisma.pullRequestReview.create({
        data: {
          organizationId,
          repositoryId: input.repositoryId,
          pullRequestId: pull.id,
          githubReviewId: BigInt(Date.now() * 1_000 + sequence + 300_000),
          authorId: input.reviewAuthorId,
          state: "CHANGES_REQUESTED",
          body: "Please add a regression test.",
          submittedAt: new Date(Date.now() - (input.reviewDaysAgo ?? 8) * DAY)
        }
      });
    }

    return issue;
  };

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    api = await startApi(modules);
    owner = await signUp(api.baseUrl, "Evidence Owner");
    member = await signUp(api.baseUrl, "Evidence Member");
    outsider = await signUp(api.baseUrl, "Outside Owner");

    organizationId = await createWorkspace(owner, "evidence");
    outsiderOrganizationId = await createWorkspace(outsider, "outside-evidence");

    await modules.prisma.member.create({
      data: {
        id: uniqueId("member"),
        organizationId,
        userId: member.userId,
        role: "member",
        createdAt: new Date()
      }
    });

    const installation = await modules.prisma.gitHubInstallation.create({
      data: {
        id: uniqueId("inst"),
        githubInstallationId: BigInt(Date.now() * 1_000 + 1),
        organizationId,
        accountLogin: "inbox-org",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(owner.userId),
        permissions: { issues: "write", metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });
    const outsiderInstallation = await modules.prisma.gitHubInstallation.create({
      data: {
        id: uniqueId("inst"),
        githubInstallationId: BigInt(Date.now() * 1_000 + 2),
        organizationId: outsiderOrganizationId,
        accountLogin: "outside-org",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(outsider.userId)
      }
    });

    const repo = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + 10),
        installationId: installation.id,
        organizationId,
        name: "core",
        fullName: "inbox-org/core",
        ownerLogin: "inbox-org",
        defaultBranch: "main",
        htmlUrl: "https://github.com/inbox-org/core",
        isActive: true,
        availability: "AVAILABLE"
      },
      select: { id: true }
    });
    repositoryId = repo.id;

    const outsiderRepo = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + 20),
        installationId: outsiderInstallation.id,
        organizationId: outsiderOrganizationId,
        name: "private",
        fullName: "outside-org/private",
        ownerLogin: "outside-org",
        defaultBranch: "main",
        htmlUrl: "https://github.com/outside-org/private",
        isActive: true,
        availability: "AVAILABLE"
      },
      select: { id: true }
    });
    outsiderRepositoryId = outsiderRepo.id;

    const author1 = await modules.prisma.gitHubActor.create({
      data: { githubId: BigInt(Date.now() * 1_000 + 100), login: "first-timer" }
    });
    const author2 = await modules.prisma.gitHubActor.create({
      data: { githubId: BigInt(Date.now() * 1_000 + 101), login: "second-author" }
    });
    const author3 = await modules.prisma.gitHubActor.create({
      data: { githubId: BigInt(Date.now() * 1_000 + 102), login: "third-author" }
    });
    const reviewer = await modules.prisma.gitHubActor.create({
      data: { githubId: BigInt(Date.now() * 1_000 + 103), login: "reviewer1" }
    });

    issue1 = await createIssue({
      repositoryId,
      number: 1,
      title: "Crash on startup",
      body: "The application crashes on startup. Expected it to open. It closes immediately. Error: websocket closed unexpectedly with code 1006",
      authorId: author1.id,
      ageDays: 20,
      updatedDaysAgo: 20,
      label: "bug"
    });
    issue2 = await createIssue({
      repositoryId,
      number: 2,
      title: "Crash on startup",
      body: "The application crashes on startup. Expected it to open. It closes immediately. Error: websocket closed unexpectedly with code 1006",
      authorId: author2.id,
      ageDays: 10,
      updatedDaysAgo: 10,
      label: "bug"
    });
    issue6 = await createIssue({
      repositoryId,
      number: 60,
      title: "Provider adapter fails after wake",
      body: "The provider adapter fails after the machine wakes from sleep. Logs are attached in the linked discussion.",
      authorId: author3.id,
      ageDays: 30,
      updatedDaysAgo: 10
    });

    await modules.prisma.issueComment.create({
      data: {
        organizationId,
        repositoryId,
        issueId: issue6.id,
        githubCommentId: BigInt(Date.now() * 1_000 + 500),
        authorId: author3.id,
        body: "Any update on this?",
        htmlUrl: "https://github.com/inbox-org/core/issues/60#comment",
        remoteCreatedAt: new Date(Date.now() - 20 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 20 * DAY)
      }
    });
    await modules.prisma.issueComment.create({
      data: {
        organizationId,
        repositoryId,
        issueId: issue6.id,
        githubCommentId: BigInt(Date.now() * 1_000 + 501),
        authorId: reviewer.id,
        body: "I saw this on a different machine too. The adapter is on an older provider version.",
        htmlUrl: "https://github.com/inbox-org/core/issues/60#comment-2",
        remoteCreatedAt: new Date(Date.now() - 10 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 10 * DAY)
      }
    });

    pull3 = await createPull({
      repositoryId,
      number: 3,
      title: "Fix reconnect backoff",
      body: "Summary: this changes the reconnect loop to use a bounded backoff. Why: the previous loop retried forever after sleep.",
      authorId: author1.id,
      ageDays: 10,
      updatedDaysAgo: 10,
      reviewers: ["reviewer1"]
    });
    pull5 = await createPull({
      repositoryId,
      number: 5,
      title: "Add provider adapter retry",
      body: "Summary: adds a retry to the provider adapter. Why: transient failures were not retried. Testing: ran the adapter suite.",
      authorId: author2.id,
      ageDays: 20,
      updatedDaysAgo: 8,
      reviewers: ["reviewer1"],
      reviewState: "CHANGES_REQUESTED",
      reviewDaysAgo: 8,
      reviewAuthorId: reviewer.id
    });
    await createPull({
      repositoryId,
      number: 6,
      title: "Document reconnect semantics",
      body: "Summary: documents the reconnect semantics. Why: the existing guide was incomplete. Testing: reviewed the rendered page.",
      authorId: author3.id,
      ageDays: 9,
      updatedDaysAgo: 9,
      reviewers: ["reviewer1", "reviewer2"]
    });
    await createPull({
      repositoryId,
      number: 7,
      title: "Improve reconnect diagnostics",
      body: "Summary: adds a diagnostic event for reconnect attempts. Why: support needs to see the backoff reason. Testing: ran the adapter suite.",
      authorId: author3.id,
      ageDays: 12,
      updatedDaysAgo: 12,
      reviewers: ["reviewer1"]
    });

    const outsideIssueRow = await modules.prisma.issue.create({
      data: {
        organizationId: outsiderOrganizationId,
        repositoryId: outsiderRepositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 900),
        number: 900,
        title: "Outside issue",
        body: "This should never be visible from the evidence workspace.",
        state: "OPEN",
        authorId: author3.id,
        htmlUrl: "https://github.com/outside-org/private/issues/900",
        remoteCreatedAt: new Date(Date.now() - 20 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 20 * DAY)
      },
      select: { id: true, number: true }
    });
    outsiderIssue = outsideIssueRow;
  });

  after(async () => {
    await api.close();
    await modules.prisma.organization.deleteMany({
      where: { id: { in: [organizationId, outsiderOrganizationId] } }
    });
    await modules.prisma.user.deleteMany({
      where: { id: { in: [owner.userId, member.userId, outsider.userId] } }
    });
  });

  it("returns explainable quality, relationship, staleness, and contributor evidence", async () => {
    const response = await get(itemPath(issue1.id));
    assert.equal(response.status, 200, await response.clone().text());
    const body = (await response.json()) as IntelligenceBody;
    const data = body.data;

    assert.equal(data.version, "maintenance-intelligence/v1");
    assert.equal(data.item.id, issue1.id);
    assert.equal(data.quality.issueType, "bug");
    assert.ok(
      data.quality.findings.some((finding) => finding.code === "missing_reproduction_steps")
    );
    assert.ok(
      data.quality.findings.every((finding) => finding.evidenceSignature.length > 0)
    );

    assert.ok(
      data.relationships.some(
        (relationship) =>
          relationship.candidate.id === issue2.id &&
          relationship.type === "potential_duplicate" &&
          relationship.confidence !== "low"
      )
    );

    assert.equal(data.staleness.state, "waiting_for_maintainer");
    assert.equal(data.contributor.isFirstTimeContributor, true);
    assert.equal(data.contributor.awaitingFirstResponse, true);
    assert.equal(data.review.reviewState, "none");
  });

  it("distinguishes waiting for review and waiting for a contributor", async () => {
    const review = await get(itemPath(pull3.id)).then((response) => response.json()) as IntelligenceBody;
    assert.equal(review.data.staleness.state, "waiting_for_review");
    assert.deepEqual(review.data.review.requestedReviewers, ["reviewer1"]);
    assert.equal(review.data.review.reviewState, "pending");
    assert.ok(
      review.data.quality.findings.some(
        (finding) => finding.code === "missing_testing_information"
      )
    );

    const changes = await get(itemPath(pull5.id)).then((response) => response.json()) as IntelligenceBody;
    assert.equal(changes.data.staleness.state, "waiting_for_contributor");
    assert.equal(changes.data.review.reviewState, "changes_requested");
  });

  it("returns unknown when the waiting party cannot be established", async () => {
    const response = await get(itemPath(issue6.id));
    const body = (await response.json()) as IntelligenceBody;
    assert.equal(body.data.staleness.state, "unknown");
    assert.equal(body.data.staleness.confidence, "low");
  });

  it("enforces workspace and repository authorization", async () => {
    const outsiderRead = await get(itemPath(issue1.id), outsider);
    assert.equal(outsiderRead.status, 403);

    const foreignIssue = await get(itemPath(outsiderIssue.id), owner);
    assert.equal(foreignIssue.status, 404);

    const outsiderDecision = await post(
      `${itemPath(issue1.id)}/decisions`,
      {
        kind: "STALENESS",
        key: "staleness",
        value: "EXEMPT"
      },
      outsider,
      uniqueId("outside-decision")
    );
    assert.equal(outsiderDecision.status, 403);
  });

  it("records idempotent finding feedback and reconsiders it when evidence changes", async () => {
    const initial = (await (await get(itemPath(issue1.id))).json()) as IntelligenceBody;
    const finding = initial.data.quality.findings.find(
      (entry) => entry.code === "missing_reproduction_steps"
    )!;
    const key = uniqueId("finding-decision");
    const body = {
      kind: "FINDING",
      key: finding.code,
      value: "DISMISSED",
      evidenceSignature: finding.evidenceSignature,
      note: "The reproduction is in the linked support thread."
    };

    const first = await post(`${itemPath(issue1.id)}/decisions`, body, owner, key);
    assert.equal(first.status, 201, await first.clone().text());
    const created = await json<{ id: string; value: string; actorUserId: string }>(first);
    assert.equal(created.actorUserId, owner.userId);

    const replay = await post(`${itemPath(issue1.id)}/decisions`, body, owner, key);
    assert.equal(replay.status, 200, await replay.clone().text());
    const replayed = (await replay.json()) as {
      data: { id: string };
      meta: { replayed: boolean };
    };
    assert.equal(replayed.meta.replayed, true);
    assert.equal(replayed.data.id, created.id);

    const conflict = await post(
      `${itemPath(issue1.id)}/decisions`,
      { ...body, value: "NOT_APPLICABLE" },
      owner,
      key
    );
    assert.equal(conflict.status, 409);

    const afterDismiss = (await (await get(itemPath(issue1.id))).json()) as IntelligenceBody;
    assert.equal(
      afterDismiss.data.quality.findings.find((entry) => entry.code === finding.code)!.status,
      "dismissed"
    );
    assert.equal(afterDismiss.data.quality.dismissedCount, 1);

    await modules.prisma.issue.update({
      where: { id: issue1.id },
      data: {
        body: "The application crashes on startup. Expected it to open. It closes immediately with more logs.",
        remoteUpdatedAt: new Date()
      }
    });

    const reconsidered = (await (await get(itemPath(issue1.id))).json()) as IntelligenceBody;
    const updated = reconsidered.data.quality.findings.find(
      (entry) => entry.code === finding.code
    )!;
    assert.equal(updated.status, "open");
    assert.equal(updated.reconsidered, true);
  });

  it("records relationship and staleness decisions without changing GitHub", async () => {
    const detail = (await (await get(itemPath(issue1.id))).json()) as IntelligenceBody;
    const relationship = detail.data.relationships.find(
      (entry) => entry.candidate.id === issue2.id
    )!;

    const confirm = await post(
      `${itemPath(issue1.id)}/decisions`,
      {
        kind: "RELATIONSHIP",
        key: relationship.key,
        relatedIssueId: issue2.id,
        value: "CONFIRMED_DUPLICATE",
        evidenceSignature: relationship.evidenceSignature
      },
      owner,
      uniqueId("relationship-decision")
    );
    assert.equal(confirm.status, 201, await confirm.clone().text());

    const afterConfirm = (await (await get(itemPath(issue1.id))).json()) as IntelligenceBody;
    assert.equal(
      afterConfirm.data.relationships.find((entry) => entry.candidate.id === issue2.id)!.status,
      "confirmed_duplicate"
    );

    const override = await post(
      `${itemPath(issue1.id)}/decisions`,
      {
        kind: "STALENESS",
        key: "staleness",
        value: "BLOCKED",
        note: "Waiting on the provider release."
      },
      owner,
      uniqueId("staleness-decision")
    );
    assert.equal(override.status, 201, await override.clone().text());

    const afterOverride = (await (await get(itemPath(issue1.id))).json()) as IntelligenceBody;
    assert.equal(afterOverride.data.staleness.state, "blocked");
    assert.equal(afterOverride.data.staleness.override?.note, "Waiting on the provider release.");

    const reset = await post(
      `${itemPath(issue1.id)}/decisions`,
      { kind: "STALENESS", key: "staleness", value: "AUTO" },
      owner,
      uniqueId("staleness-reset")
    );
    assert.equal(reset.status, 201, await reset.clone().text());
    const afterReset = (await (await get(itemPath(issue1.id))).json()) as IntelligenceBody;
    assert.equal(afterReset.data.staleness.state, "waiting_for_maintainer");

    const foreignRelationship = await post(
      `${itemPath(issue1.id)}/decisions`,
      {
        kind: "RELATIONSHIP",
        key: "relationship:foreign",
        relatedIssueId: outsiderIssue.id,
        value: "RELATED"
      },
      owner,
      uniqueId("foreign-relationship")
    );
    assert.equal(foreignRelationship.status, 400);

    assert.equal(
      await modules.prisma.maintenanceAction.count({ where: { organizationId } }),
      0
    );
  });

  it("surfaces bounded contextual signals in the inbox without blocking it", async () => {
    const response = await get(
      `/api/v1/workspaces/${organizationId}/inbox?state=active&limit=50`
    );
    assert.equal(response.status, 200, await response.clone().text());
    const body = (await response.json()) as InboxBody;

    const first = body.data.items.find((item) => item.id === issue1.id)!;
    assert.ok(first);
    assert.ok(first.signals.some((signal) => signal.kind === "needs_context"));
    assert.ok(
      first.signals.some((signal) =>
        [
          "waiting_for_maintainer",
          "waiting_for_contributor",
          "waiting_for_review",
          "awaiting_information",
          "blocked"
        ].includes(signal.kind)
      )
    );
    assert.ok(first.signals.length <= 2);

    const pull = body.data.items.find((item) => item.id === pull3.id)!;
    assert.ok(pull);
    assert.ok(pull.signals.some((signal) => signal.kind === "waiting_for_review"));
  });

  it("derives bounded workspace insights without contributor scores", async () => {
    const response = await get(
      `/api/v1/workspaces/${organizationId}/intelligence/insights`
    );
    assert.equal(response.status, 200, await response.clone().text());
    const body = (await response.json()) as InsightsBody;
    const types = body.data.insights.map((insight) => insight.type);

    assert.ok(types.includes("first_response"));
    assert.ok(types.includes("review_bottleneck"));
    assert.ok(types.includes("waiting_review"));
    assert.ok(body.data.scanned.openIssues >= 3);
    assert.ok(body.data.scanned.openPullRequests >= 3);
    assert.equal(body.data.scanned.truncated, false);

    for (const insight of body.data.insights) {
      assert.ok(insight.evidence.length > 0);
      assert.ok(insight.count > 0);
      assert.ok(!/score|rank|leaderboard|burnout/i.test(insight.title));
    }

    const filtered = await get(
      `/api/v1/workspaces/${organizationId}/intelligence/insights?repositoryId=${repositoryId}`
    );
    assert.equal(filtered.status, 200);

    const invalid = await get(
      `/api/v1/workspaces/${organizationId}/intelligence/insights?repositoryId=${outsiderRepositoryId}`
    );
    assert.equal(invalid.status, 400);
  });

  it("keeps decisions visible to workspace members but not other workspaces", async () => {
    const memberRead = await get(itemPath(issue1.id), member);
    assert.equal(memberRead.status, 200);
    const memberBody = (await memberRead.json()) as IntelligenceBody;
    assert.ok(
      memberBody.data.relationships.some((entry) => entry.status === "confirmed_duplicate")
    );

    const outsiderRead = await get(itemPath(issue1.id), outsider);
    assert.equal(outsiderRead.status, 403);
  });
});
