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
import {
  POLICY_SCHEMA_VERSION,
  POLICY_VALIDATION_VERSION,
  parsePolicyYaml,
  policyContentHash
} from "../src/policy/schema.js";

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

type PolicyBody = {
  data: {
    status: string;
    mode: string | null;
    rules: { id: string; trust: string; action: { type: string } | null }[];
    revision: { id: string; contentSha: string; status: string } | null;
    validationErrors: { path: string; message: string }[];
    permissions: { contentsRead: boolean; issuesWrite: boolean; known: boolean };
    safety: {
      shadowOnly: boolean;
      autonomousExecutionEnabled: boolean;
      maximumEffectivePermission: string;
    };
    active: boolean;
    lastError: string | null;
  };
};

type EvaluationBody = {
  data: {
    items: {
      resource: { id: string; kind: string; number: number };
      status: string;
      matched: boolean;
      simulated: boolean;
      executed: boolean;
      matchedCount: number;
      rules: {
        ruleId: string;
        status: string;
        configuredTrust: string;
        effectivePermission: string;
        executionEligibility: string;
        simulated: boolean;
        executed: boolean;
        proposedAction: { type: string } | null;
        blockedReasons: string[];
      }[];
      policyRevision: { id: string };
    }[];
    run: {
      id: string;
      evaluatedCount: number;
      matchedCount: number;
      simulatedCount: number;
      blockedCount: number;
    };
    summary: {
      scope: string;
      evaluated: number;
      matched: number;
      blocked: number;
      simulated: number;
      executed: number;
    };
  };
};

const VALID_POLICY = `version: 1
mode: shadow
defaults:
  trust: observe
rules:
  - id: missing-repro
    description: Identify bug reports missing reproduction steps
    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
        min_confidence: moderate
    trust: suggest
    action:
      type: issue.add_label
      label: needs-info

  - id: waiting-review
    description: Recommend action on pull requests waiting for review
    when:
      intelligence:
        type: waiting_context
        state: waiting_for_review
        inactive_days: 7
    trust: act
    action:
      type: pull.close

  - id: blocked-wrong-target
    description: Show a blocked action when the target type is wrong
    when:
      intelligence:
        type: waiting_context
        state: waiting_for_review
        inactive_days: 7
    trust: act
    action:
      type: issue.close

  - id: observe-close
    description: Observe a possible close without suggesting execution
    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
    trust: observe
    action:
      type: issue.close
`;

const SIMPLER_POLICY = `version: 1
mode: shadow
defaults:
  trust: observe
rules:
  - id: waiting-maintainer
    description: Watch for maintainer waiting context
    when:
      intelligence:
        type: waiting_context
        state: waiting_for_maintainer
    trust: suggest
`;

describeIntegration("repository policy and shadow-mode api", () => {
  let modules: TestModules;
  let api: RunningApi;
  let owner: Session;
  let member: Session;
  let outsider: Session;
  let organizationId: string;
  let outsiderOrganizationId: string;
  let repositoryId: string;
  let outsiderRepositoryId: string;
  let issueId: string;
  let pullIssueId: string;
  let validRevisionId: string;
  let firstEvaluationRunId: string;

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

  const policyPath = (repoId = repositoryId) =>
    `/api/v1/workspaces/${organizationId}/repositories/${repoId}/policy`;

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

  const seedPolicy = async (yaml: string, status: "VALID" | "INVALID" = "VALID") => {
    const parsed = parsePolicyYaml(yaml);
    const contentSha = policyContentHash(yaml);
    const revision = await modules.prisma.policyRevision.upsert({
      where: {
        repositoryId_contentSha_validationVersion: {
          repositoryId,
          contentSha,
          validationVersion: POLICY_VALIDATION_VERSION
        }
      },
      create: {
        organizationId,
        repositoryId,
        contentSha,
        commitSha: "test-commit",
        schemaVersion: parsed.valid ? POLICY_SCHEMA_VERSION : null,
        mode: parsed.valid
          ? parsed.config!.mode === "shadow"
            ? "SHADOW"
            : "DISABLED"
          : null,
        status,
        source: yaml,
        sourceBytes: Buffer.byteLength(yaml, "utf8"),
        config: parsed.config
          ? (parsed.config as never)
          : undefined,
        errors: parsed.errors as never,
        validationVersion: POLICY_VALIDATION_VERSION
      },
      update: {},
      select: { id: true }
    });

    await modules.prisma.repositoryPolicy.upsert({
      where: { repositoryId },
      create: {
        organizationId,
        repositoryId,
        status,
        sourceBranch: "main",
        currentRevisionId: revision.id,
        lastValidRevisionId: status === "VALID" ? revision.id : null,
        lastSyncedAt: new Date()
      },
      update: {
        status,
        sourceBranch: "main",
        currentRevisionId: revision.id,
        ...(status === "VALID" ? { lastValidRevisionId: revision.id } : {}),
        lastSyncedAt: new Date(),
        lastError: status === "INVALID" ? "Invalid policy" : null
      }
    });

    return revision.id;
  };

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    api = await startApi(modules);
    owner = await signUp(api.baseUrl, "Policy Owner");
    member = await signUp(api.baseUrl, "Policy Member");
    outsider = await signUp(api.baseUrl, "Policy Outsider");

    organizationId = await createWorkspace(owner, "policy");
    outsiderOrganizationId = await createWorkspace(outsider, "outside-policy");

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
        accountLogin: "policy-org",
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
        accountLogin: "outside-policy",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(outsider.userId),
        permissions: { issues: "write", metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });

    const repository = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + 10),
        installationId: installation.id,
        organizationId,
        name: "core",
        fullName: "policy-org/core",
        ownerLogin: "policy-org",
        defaultBranch: "main",
        htmlUrl: "https://github.com/policy-org/core",
        isActive: true,
        availability: "AVAILABLE"
      },
      select: { id: true }
    });
    repositoryId = repository.id;

    const outsiderRepository = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + 20),
        installationId: outsiderInstallation.id,
        organizationId: outsiderOrganizationId,
        name: "private",
        fullName: "outside-policy/private",
        ownerLogin: "outside-policy",
        defaultBranch: "main",
        htmlUrl: "https://github.com/outside-policy/private",
        isActive: true,
        availability: "AVAILABLE"
      },
      select: { id: true }
    });
    outsiderRepositoryId = outsiderRepository.id;

    const author = await modules.prisma.gitHubActor.create({
      data: { githubId: BigInt(Date.now() * 1_000 + 100), login: "contributor" }
    });
    const reviewer = await modules.prisma.gitHubActor.create({
      data: { githubId: BigInt(Date.now() * 1_000 + 101), login: "reviewer1" }
    });

    const bugLabel = await modules.prisma.repositoryLabel.create({
      data: {
        organizationId,
        repositoryId,
        githubLabelId: BigInt(Date.now() * 1_000 + 200),
        name: "bug",
        color: "d73a4a"
      }
    });

    const bug = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 300),
        number: 118,
        title: "Crash on startup",
        body: "The application crashes on startup. Expected it to open. It closes immediately. Error: websocket closed unexpectedly with code 1006",
        state: "OPEN",
        authorId: author.id,
        htmlUrl: "https://github.com/policy-org/core/issues/118",
        remoteCreatedAt: new Date(Date.now() - 20 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 20 * DAY)
      },
      select: { id: true }
    });
    issueId = bug.id;
    await modules.prisma.issueLabel.create({
      data: { issueId: bug.id, labelId: bugLabel.id }
    });

    const pullIssue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 301),
        number: 142,
        title: "Fix reconnect backoff",
        body: "Summary: bounds the reconnect loop. Why: it retried forever after sleep.",
        state: "OPEN",
        authorId: author.id,
        htmlUrl: "https://github.com/policy-org/core/pull/142",
        remoteCreatedAt: new Date(Date.now() - 10 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 10 * DAY)
      },
      select: { id: true }
    });
    pullIssueId = pullIssue.id;
    const pull = await modules.prisma.pullRequest.create({
      data: {
        issueId: pullIssue.id,
        organizationId,
        repositoryId,
        githubPullRequestId: BigInt(Date.now() * 1_000 + 400),
        state: "OPEN",
        draft: false,
        baseRef: "main",
        headRef: "feature/reconnect",
        htmlUrl: "https://github.com/policy-org/core/pull/142",
        remoteCreatedAt: new Date(Date.now() - 10 * DAY),
        remoteUpdatedAt: new Date(Date.now() - 10 * DAY)
      },
      select: { id: true }
    });
    await modules.prisma.pullRequestRequestedReviewer.create({
      data: { pullRequestId: pull.id, actorId: reviewer.id }
    });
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

  it("reports an unsynced policy with explicit permission visibility", async () => {
    const response = await get(policyPath());
    assert.equal(response.status, 200, await response.clone().text());
    const body = (await response.json()) as PolicyBody;
    assert.equal(body.data.status, "not_synced");
    assert.equal(body.data.active, false);
    assert.equal(body.data.permissions.contentsRead, false);
    assert.equal(body.data.permissions.issuesWrite, true);
    assert.equal(body.data.safety.shadowOnly, true);
    assert.equal(body.data.safety.autonomousExecutionEnabled, false);
    assert.equal(body.data.safety.maximumEffectivePermission, "suggest");
  });

  it("validates YAML without persisting a revision", async () => {
    const before = await modules.prisma.policyRevision.count({ where: { organizationId } });
    const valid = await post(`${policyPath()}/validate`, { source: VALID_POLICY });
    assert.equal(valid.status, 200, await valid.clone().text());
    const validBody = await json<{
      valid: boolean;
      summary: { ruleCount: number; mode: string };
    }>(valid);
    assert.equal(validBody.valid, true);
    assert.equal(validBody.summary.ruleCount, 4);
    assert.equal(validBody.summary.mode, "shadow");

    const invalid = await post(`${policyPath()}/validate`, {
      source: "version: 1\nmode: shadow\nrules:\n  - id: x\n"
    });
    const invalidBody = await json<{ valid: boolean; errors: unknown[] }>(invalid);
    assert.equal(invalidBody.valid, false);
    assert.ok(invalidBody.errors.length > 0);

    const after = await modules.prisma.policyRevision.count({ where: { organizationId } });
    assert.equal(after, before);
  });

  it("exposes a valid revision with rule summaries", async () => {
    validRevisionId = await seedPolicy(VALID_POLICY);
    const response = await get(policyPath());
    const body = (await response.json()) as PolicyBody;
    assert.equal(body.data.status, "valid");
    assert.equal(body.data.mode, "shadow");
    assert.equal(body.data.active, true);
    assert.equal(body.data.rules.length, 4);
    assert.ok(body.data.rules.some((rule) => rule.id === "missing-repro"));
    assert.ok(body.data.revision);
    assert.equal(body.data.revision!.id, validRevisionId);
  });

  it("allows members to inspect but not to evaluate or sync", async () => {
    const inspect = await get(policyPath(), member);
    assert.equal(inspect.status, 200);

    const evaluate = await post(
      `${policyPath()}/evaluate`,
      {},
      member,
      uniqueId("member-evaluate")
    );
    assert.equal(evaluate.status, 403);

    const sync = await post(`${policyPath()}/sync`, {}, member);
    assert.equal(sync.status, 403);

    const outsiderRead = await get(policyPath(), outsider);
    assert.equal(outsiderRead.status, 403);

    const foreignRepository = await get(policyPath(outsiderRepositoryId), owner);
    assert.equal(foreignRepository.status, 404);
  });

  it("records a bounded shadow evaluation with no execution", async () => {
    const response = await post(
      `${policyPath()}/evaluate`,
      {},
      owner,
      uniqueId("shadow-run")
    );
    assert.equal(response.status, 200, await response.clone().text());
    const body = (await response.json()) as EvaluationBody;
    const data = body.data;

    assert.ok(data.run);
    assert.equal(data.run.blockedCount, 1);
    assert.ok(data.items.length >= 2);
    assert.equal(data.summary.scope, "latest_run");
    assert.equal(data.summary.executed, 0);
    assert.ok(data.items.every((item) => item.executed === false));
    assert.ok(data.items.every((item) => item.policyRevision.id === validRevisionId));

    const bug = data.items.find((item) => item.resource.id === issueId)!;
    assert.ok(bug);
    assert.equal(bug.matched, true);
    assert.equal(bug.simulated, true);
    const addLabel = bug.rules.find((rule) => rule.ruleId === "missing-repro")!;
    assert.equal(addLabel.status, "matched");
    assert.equal(addLabel.configuredTrust, "suggest");
    assert.equal(addLabel.effectivePermission, "suggest");
    assert.equal(addLabel.executionEligibility, "maintainer_approval");
    assert.equal(addLabel.simulated, true);
    assert.equal(addLabel.executed, false);
    assert.equal(addLabel.proposedAction?.type, "issue.add_label");

    const observeClose = bug.rules.find((rule) => rule.ruleId === "observe-close")!;
    assert.equal(observeClose.effectivePermission, "observe");
    assert.equal(observeClose.simulated, false);

    const pull = data.items.find((item) => item.resource.id === pullIssueId)!;
    assert.ok(pull);
    const waiting = pull.rules.find((rule) => rule.ruleId === "waiting-review")!;
    assert.equal(waiting.configuredTrust, "act");
    assert.equal(waiting.effectivePermission, "suggest");
    assert.equal(waiting.executionEligibility, "maintainer_approval");
    assert.ok(
      waiting.blockedReasons.some((reason) => /Automatic execution is not enabled/.test(reason))
    );

    const wrongTarget = pull.rules.find(
      (rule) => rule.ruleId === "blocked-wrong-target"
    )!;
    assert.equal(wrongTarget.status, "blocked");
    assert.equal(wrongTarget.executionEligibility, "blocked");
    assert.equal(wrongTarget.effectivePermission, "observe");

    firstEvaluationRunId = data.run.id;
    assert.equal(
      await modules.prisma.policyEvaluation.count({ where: { runId: data.run.id, executed: true } }),
      0
    );
  });

  it("replays the same idempotency key without duplicating a run", async () => {
    const key = uniqueId("idempotent-shadow");
    const first = await post(`${policyPath()}/evaluate`, {}, owner, key);
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as EvaluationBody;

    const second = await post(`${policyPath()}/evaluate`, {}, owner, key);
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as EvaluationBody;

    assert.equal(firstBody.data.run.id, secondBody.data.run.id);
    assert.equal(
      await modules.prisma.policyEvaluationRun.count({
        where: { organizationId, idempotencyKey: key }
      }),
      1
    );
  });

  it("blocks simulated actions when the GitHub App permission is missing", async () => {
    await modules.prisma.gitHubInstallation.updateMany({
      where: { organizationId },
      data: {
        permissions: { metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });

    const response = await post(
      `${policyPath()}/evaluate`,
      {},
      owner,
      uniqueId("permission-block")
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as EvaluationBody;
    const bug = body.data.items.find((item) => item.resource.id === issueId)!;
    const addLabel = bug.rules.find((rule) => rule.ruleId === "missing-repro")!;
    assert.equal(addLabel.executionEligibility, "blocked");
    assert.equal(addLabel.effectivePermission, "observe");
    assert.ok(addLabel.blockedReasons.some((reason) => /issues: write/.test(reason)));

    await modules.prisma.gitHubInstallation.updateMany({
      where: { organizationId },
      data: {
        permissions: { issues: "write", metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });
  });

  it("respects an explicit evaluation limit", async () => {
    const response = await post(
      `${policyPath()}/evaluate?limit=1`,
      {},
      owner,
      uniqueId("limited-shadow")
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as EvaluationBody;
    assert.equal(body.data.items.length, 1);
    assert.equal(body.data.run.evaluatedCount, 1);
  });

  it("lists evaluation history with the original policy revision", async () => {
    const response = await get(`${policyPath()}/evaluations?limit=10`);
    assert.equal(response.status, 200, await response.clone().text());
    const body = (await response.json()) as {
      data: {
        items: { id: string; runId: string; policyRevision: { id: string }; executed: boolean }[];
        run: { id: string } | null;
        summary: { scope: string; executed: number };
      };
    };
    assert.ok(body.data.items.length > 0);
    assert.ok(body.data.items.every((item) => item.policyRevision.id === validRevisionId));
    assert.equal(body.data.summary.executed, 0);
    assert.ok(body.data.run);

    const byRun = await get(
      `${policyPath()}/evaluations?runId=${firstEvaluationRunId}`
    );
    const byRunBody = (await byRun.json()) as {
      data: { items: { runId: string }[]; run: { id: string } };
    };
    assert.ok(byRunBody.data.items.every((item) => item.runId === firstEvaluationRunId));
    assert.equal(byRunBody.data.run.id, firstEvaluationRunId);
  });

  it("preserves historical evaluations when the policy revision changes", async () => {
    const newRevision = await seedPolicy(SIMPLER_POLICY);
    const response = await post(
      `${policyPath()}/evaluate`,
      {},
      owner,
      uniqueId("revision-change")
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as EvaluationBody;
    assert.ok(body.data.items.every((item) => item.policyRevision.id === newRevision));

    const old = await get(`${policyPath()}/evaluations?runId=${firstEvaluationRunId}`);
    const oldBody = (await old.json()) as {
      data: { items: { policyRevision: { id: string } }[] };
    };
    assert.ok(
      oldBody.data.items.every(
        (item) => item.policyRevision.id === validRevisionId && item.policyRevision.id !== newRevision
      )
    );
  });

  it("fails closed for an invalid policy and reports validation errors", async () => {
    const invalidYaml = "version: 1\nmode: shadow\nrules:\n  - id: broken\n";
    const revision = await seedPolicy(invalidYaml, "INVALID");
    const policy = await get(policyPath());
    const policyBody = (await policy.json()) as PolicyBody;
    assert.equal(policyBody.data.status, "invalid");
    assert.equal(policyBody.data.active, false);
    assert.ok(policyBody.data.validationErrors.length > 0);
    assert.equal(policyBody.data.revision?.id, revision);

    const evaluation = await post(
      `${policyPath()}/evaluate`,
      {},
      owner,
      uniqueId("invalid-policy")
    );
    assert.equal(evaluation.status, 409);
  });

  it("requires Contents: Read before syncing and blocks evaluation when not active", async () => {
    await seedPolicy(SIMPLER_POLICY);
    await modules.prisma.gitHubInstallation.updateMany({
      where: { organizationId },
      data: {
        permissions: { issues: "write", metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });

    const response = await post(`${policyPath()}/sync`, {}, owner);
    assert.equal(response.status, 200, await response.clone().text());
    const body = (await response.json()) as PolicyBody;
    assert.equal(body.data.status, "permission_required");
    assert.equal(body.data.permissions.contentsRead, false);
    assert.match(body.data.lastError ?? "", /Contents: Read/);

    const evaluation = await post(
      `${policyPath()}/evaluate`,
      {},
      owner,
      uniqueId("inactive-policy")
    );
    assert.equal(evaluation.status, 409);
  });

  it("never creates an action, outbox event, or executed evaluation", async () => {
    assert.equal(
      await modules.prisma.maintenanceAction.count({ where: { organizationId } }),
      0
    );
    assert.equal(
      await modules.prisma.outboxEvent.count({
        where: { eventType: { contains: "action" } }
      }),
      0
    );
    assert.equal(
      await modules.prisma.policyEvaluation.count({
        where: { organizationId, executed: true }
      }),
      0
    );
  });
});
