import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Prisma } from "@backtrack/database";

import type {
  ExecutionAutomationContext,
  ExecutionMode
} from "../src/execution/actions.js";
import type { PolicyConfig } from "../src/policy/schema.js";
import {
  assertIntegrationPrerequisites,
  integrationGate,
  loadModules,
  uniqueId,
  uniqueSlug,
  verifiedInstallation,
  type TestModules
} from "./helpers.js";

/**
 * Application modules are imported dynamically after `helpers` has pointed
 * DATABASE_URL at the disposable test database. A static import here would
 * initialize Prisma against the configured application database instead.
 */
let evaluateExecutionSafety: typeof import("../src/execution/actions.js").evaluateExecutionSafety;
let validatePolicyRecommendation: typeof import("../src/execution/evidence.js").validatePolicyRecommendation;
let createPolicyExecution: typeof import("../src/execution/service.js").createPolicyExecution;
let loadPolicyCandidateForIssue: typeof import("../src/policy/intelligence.js").loadPolicyCandidateForIssue;
let evaluatePolicy: typeof import("../src/policy/evaluator.js").evaluatePolicy;
let executionActiveLockKey: typeof import("../src/policy/signature.js").executionActiveLockKey;
let POLICY_SCHEMA_VERSION: number;
let POLICY_VALIDATION_VERSION: string;
let parsePolicyYaml: typeof import("../src/policy/schema.js").parsePolicyYaml;
let policyContentHash: typeof import("../src/policy/schema.js").policyContentHash;

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

const POLICY = `version: 1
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

  - id: auto-add-label
    description: Automatically triage incomplete bug reports
    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
        min_confidence: moderate
    trust: act_with_undo
    action:
      type: issue.add_label
      label: triage

  - id: auto-close
    description: A close action that automation must never perform
    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
        min_confidence: moderate
    trust: act_with_undo
    action:
      type: issue.close
`;

const INCOMPLETE_BUG_BODY =
  "The application crashes on startup. Expected it to open. It closes immediately. Error: websocket closed unexpectedly with code 1006";

const automationOn: ExecutionAutomationContext = {
  globalEnabled: true,
  workspaceEnabled: true,
  repositoryEnabled: true,
  ruleEnabled: true,
  budgetAvailable: true,
  circuitClosed: true
};

type EvaluationSeed = Awaited<ReturnType<typeof buildEvaluation>>;

interface ExecutionFixture {
  userId: string;
  organizationId: string;
  installationId: string;
  repositoryId: string;
  revisionId: string;
  config: PolicyConfig;
  issueHumanId: string;
  issueAutoId: string;
  issueEvidenceId: string;
  issueConcurrentId: string;
  issueNumbers: Record<string, number>;
}

describeIntegration("stage 12 execution foundation", () => {
  let modules: TestModules;
  let fixture: ExecutionFixture;
  let humanExecution: {
    id: string;
    idempotencyKey: string;
    seed: EvaluationSeed;
  };
  let autoExecution: {
    id: string;
    seed: EvaluationSeed;
  };

  const policyRef = () => ({
    id: fixture.revisionId,
    contentSha: policyContentHash(POLICY),
    commitSha: "test-commit",
    schemaVersion: POLICY_SCHEMA_VERSION
  });

  const buildEvaluation = async (
    issueId: string,
    evaluatedAt: Date = new Date()
  ) => {
    const candidate = await loadPolicyCandidateForIssue(
      fixture.organizationId,
      fixture.repositoryId,
      issueId,
      evaluatedAt
    );
    assert.ok(candidate, `candidate for ${issueId}`);

    const output = evaluatePolicy({
      policy: fixture.config,
      revision: policyRef(),
      resource: candidate.resource,
      intelligence: candidate.intelligence,
      installationPermissions: { issues: "write", metadata: "read" },
      repositoryAvailable: true,
      installationActive: true,
      now: evaluatedAt
    });

    const run = await modules.prisma.policyEvaluationRun.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        policyRevisionId: fixture.revisionId,
        trigger: "MANUAL",
        status: "COMPLETED",
        triggeredByUserId: fixture.userId,
        idempotencyKey: uniqueId("exec-run"),
        resourceLimit: 10,
        evaluatedCount: 1,
        matchedCount: output.matchedCount,
        simulatedCount: output.simulatedCount,
        insufficientCount: output.insufficientCount,
        startedAt: evaluatedAt,
        completedAt: evaluatedAt
      },
      select: { id: true }
    });

    const evaluation = await modules.prisma.policyEvaluation.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        runId: run.id,
        policyRevisionId: fixture.revisionId,
        issueId,
        resourceKind: "ISSUE",
        resourceNumber: candidate.resource.number,
        resourceTitle: candidate.resource.title,
        resourceHtmlUrl: candidate.resource.htmlUrl,
        status: "EVALUATED",
        matched: output.matchedCount > 0,
        rulesEvaluated: output.results.length,
        matchedCount: output.matchedCount,
        insufficientCount: output.insufficientCount,
        simulatedAction: output.simulatedCount > 0,
        executed: false,
        results: output.results as unknown as Prisma.InputJsonValue,
        evaluatedAt
      },
      select: { id: true }
    });

    return { evaluationId: evaluation.id, output, candidate };
  };

  const safetyFor = (
    seed: EvaluationSeed,
    ruleId: string,
    mode: ExecutionMode,
    overrides: {
      permissions?: Record<string, string> | null;
      repositoryAvailable?: boolean;
      installationActive?: boolean;
      policyRevisionActive?: boolean;
      ruleEnabled?: boolean;
      evidenceFresh?: boolean;
      approvalValid?: boolean;
      automation?: ExecutionAutomationContext;
    } = {}
  ) => {
    const rule = fixture.config.rules.find((entry) => entry.id === ruleId);
    assert.ok(rule?.action, `rule ${ruleId}`);
    const configuredTrust =
      seed.output.results.find((entry) => entry.ruleId === ruleId)?.configuredTrust;
    assert.ok(configuredTrust, `trust for ${ruleId}`);

    return evaluateExecutionSafety({
      action: rule.action,
      resourceKind: seed.candidate.resource.kind,
      mode,
      configuredTrust,
      repositoryAvailable: overrides.repositoryAvailable ?? true,
      installationActive: overrides.installationActive ?? true,
      installationPermissions:
        overrides.permissions === undefined
          ? { issues: "write", metadata: "read" }
          : overrides.permissions,
      policyRevisionActive: overrides.policyRevisionActive ?? true,
      ruleEnabled: overrides.ruleEnabled ?? true,
      evidenceFresh: overrides.evidenceFresh ?? true,
      approvalValid: overrides.approvalValid ?? true,
      automation: overrides.automation ?? automationOn
    });
  };

  const validate = (
    seed: EvaluationSeed,
    ruleId: string,
    overrides: {
      organizationId?: string;
      expectedEvidenceSignature?: string;
      expectedActionFingerprint?: string;
    } = {}
  ) =>
    validatePolicyRecommendation({
      organizationId: overrides.organizationId ?? fixture.organizationId,
      repositoryId: fixture.repositoryId,
      evaluationId: seed.evaluationId,
      ruleId,
      expectedEvidenceSignature: overrides.expectedEvidenceSignature,
      expectedActionFingerprint: overrides.expectedActionFingerprint
    });

  const createIssue = async (
    organizationId: string,
    repositoryId: string,
    number: number,
    body: string,
    authorId: string,
    labelId: string
  ) => {
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + number),
        number,
        title: `Crash on startup ${number}`,
        body,
        state: "OPEN",
        authorId,
        htmlUrl: `https://github.com/stage12/execution/issues/${number}`,
        remoteCreatedAt: new Date(Date.now() - 20 * 86_400_000),
        remoteUpdatedAt: new Date(Date.now() - 20 * 86_400_000)
      },
      select: { id: true }
    });
    await modules.prisma.issueLabel.create({
      data: { issueId: issue.id, labelId }
    });
    return issue.id;
  };

  const seedPolicyRevision = async (yaml: string) => {
    const parsed = parsePolicyYaml(yaml);
    assert.equal(parsed.valid, true, JSON.stringify(parsed.errors));
    const contentSha = policyContentHash(yaml);
    const revision = await modules.prisma.policyRevision.create({
      data: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        contentSha,
        commitSha: `commit-${contentSha.slice(0, 8)}`,
        schemaVersion: POLICY_SCHEMA_VERSION,
        mode: "SHADOW",
        status: "VALID",
        source: yaml,
        sourceBytes: Buffer.byteLength(yaml, "utf8"),
        config: parsed.config as unknown as Prisma.InputJsonValue,
        errors: [] as unknown as Prisma.InputJsonValue,
        validationVersion: POLICY_VALIDATION_VERSION
      },
      select: { id: true }
    });
    await modules.prisma.repositoryPolicy.upsert({
      where: { repositoryId: fixture.repositoryId },
      create: {
        organizationId: fixture.organizationId,
        repositoryId: fixture.repositoryId,
        status: "VALID",
        sourceBranch: "main",
        currentRevisionId: revision.id,
        lastValidRevisionId: revision.id,
        lastSyncedAt: new Date()
      },
      update: {
        status: "VALID",
        currentRevisionId: revision.id,
        lastValidRevisionId: revision.id,
        lastSyncedAt: new Date(),
        lastError: null
      }
    });
    return { revisionId: revision.id, config: parsed.config! };
  };

  const restorePolicy = async () => {
    await modules.prisma.policyRevision.update({
      where: { id: fixture.revisionId },
      data: { config: fixture.config as unknown as Prisma.InputJsonValue }
    });
    await modules.prisma.repositoryPolicy.update({
      where: { repositoryId: fixture.repositoryId },
      data: { currentRevisionId: fixture.revisionId, status: "VALID" }
    });
  };

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();

    ({ evaluateExecutionSafety } = await import("../src/execution/actions.js"));
    ({ validatePolicyRecommendation } = await import("../src/execution/evidence.js"));
    ({ createPolicyExecution } = await import("../src/execution/service.js"));
    ({ loadPolicyCandidateForIssue } = await import("../src/policy/intelligence.js"));
    ({ evaluatePolicy } = await import("../src/policy/evaluator.js"));
    ({ executionActiveLockKey } = await import("../src/policy/signature.js"));
    ({
      POLICY_SCHEMA_VERSION,
      POLICY_VALIDATION_VERSION,
      parsePolicyYaml,
      policyContentHash
    } = await import("../src/policy/schema.js"));

    const parsed = parsePolicyYaml(POLICY);
    assert.equal(parsed.valid, true, JSON.stringify(parsed.errors));

    const userId = uniqueId("user");
    const organizationId = uniqueId("org");
    await modules.prisma.user.create({
      data: { id: userId, name: "Stage 12 Owner", email: `${userId}@example.test` }
    });
    await modules.prisma.organization.create({
      data: {
        id: organizationId,
        name: "Stage 12",
        slug: uniqueSlug("stage12"),
        createdAt: new Date()
      }
    });
    await modules.prisma.member.create({
      data: {
        id: uniqueId("member"),
        organizationId,
        userId,
        role: "owner",
        createdAt: new Date()
      }
    });

    const installation = await modules.prisma.gitHubInstallation.create({
      data: {
        id: uniqueId("inst"),
        githubInstallationId: BigInt(Date.now() * 1_000 + 7),
        organizationId,
        accountLogin: "stage12",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(userId),
        permissions: { issues: "write", metadata: "read" },
        permissionsUpdatedAt: new Date()
      },
      select: { id: true }
    });

    const repository = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + 8),
        installationId: installation.id,
        organizationId,
        name: "execution",
        fullName: "stage12/execution",
        ownerLogin: "stage12",
        defaultBranch: "main",
        htmlUrl: "https://github.com/stage12/execution",
        isActive: true,
        availability: "AVAILABLE"
      },
      select: { id: true }
    });

    const author = await modules.prisma.gitHubActor.create({
      data: { githubId: BigInt(Date.now() * 1_000 + 9), login: "reporter" }
    });
    const label = await modules.prisma.repositoryLabel.create({
      data: {
        organizationId,
        repositoryId: repository.id,
        githubLabelId: BigInt(Date.now() * 1_000 + 10),
        name: "bug",
        color: "d73a4a"
      }
    });

    const revision = await modules.prisma.policyRevision.create({
      data: {
        organizationId,
        repositoryId: repository.id,
        contentSha: policyContentHash(POLICY),
        commitSha: "stage12-commit",
        schemaVersion: POLICY_SCHEMA_VERSION,
        mode: "SHADOW",
        status: "VALID",
        source: POLICY,
        sourceBytes: Buffer.byteLength(POLICY, "utf8"),
        config: parsed.config as unknown as Prisma.InputJsonValue,
        errors: [] as unknown as Prisma.InputJsonValue,
        validationVersion: POLICY_VALIDATION_VERSION
      },
      select: { id: true }
    });
    await modules.prisma.repositoryPolicy.create({
      data: {
        organizationId,
        repositoryId: repository.id,
        status: "VALID",
        sourceBranch: "main",
        currentRevisionId: revision.id,
        lastValidRevisionId: revision.id,
        lastSyncedAt: new Date()
      }
    });

    const issueHumanId = await createIssue(
      organizationId, repository.id, 118, INCOMPLETE_BUG_BODY, author.id, label.id
    );
    const issueAutoId = await createIssue(
      organizationId, repository.id, 119, INCOMPLETE_BUG_BODY, author.id, label.id
    );
    const issueEvidenceId = await createIssue(
      organizationId, repository.id, 120, INCOMPLETE_BUG_BODY, author.id, label.id
    );
    const issueConcurrentId = await createIssue(
      organizationId, repository.id, 121, INCOMPLETE_BUG_BODY, author.id, label.id
    );

    fixture = {
      userId,
      organizationId,
      installationId: installation.id,
      repositoryId: repository.id,
      revisionId: revision.id,
      config: parsed.config!,
      issueHumanId,
      issueAutoId,
      issueEvidenceId,
      issueConcurrentId,
      issueNumbers: {
        [issueHumanId]: 118,
        [issueAutoId]: 119,
        [issueEvidenceId]: 120,
        [issueConcurrentId]: 121
      }
    };
  });

  after(async () => {
    const executions = await modules.prisma.policyExecution.findMany({
      where: { organizationId: fixture.organizationId },
      select: { maintenanceActionId: true }
    });
    const actionIds = executions
      .map((entry) => entry.maintenanceActionId)
      .filter((id): id is string => id !== null);
    if (actionIds.length > 0) {
      await modules.prisma.outboxEvent.deleteMany({
        where: { dedupeKey: { in: actionIds.map((id) => `action:${id}`) } }
      });
    }
    await modules.prisma.policyExecution.deleteMany({
      where: { organizationId: fixture.organizationId }
    });
    await modules.prisma.organization.deleteMany({
      where: { id: fixture.organizationId }
    });
    await modules.prisma.user.deleteMany({ where: { id: fixture.userId } });
  });

  it("validates a fresh recommendation and binds exact evidence and action", async () => {
    const seed = await buildEvaluation(fixture.issueHumanId);
    const validation = await validate(seed, "missing-repro");

    assert.equal(validation.valid, true, validation.reasons.join("; "));
    assert.equal(validation.status, "valid");
    assert.equal(validation.action?.action, "issue.add_label");
    assert.equal(validation.action?.label, "needs-info");
    assert.equal(validation.action?.expectedState, "open");
    assert.match(validation.evidenceSignature ?? "", /^[a-f0-9]{64}$/);
    assert.match(validation.actionFingerprint ?? "", /^[a-f0-9]{64}$/);
    assert.equal(validation.evidenceSignature, validation.storedEvidenceSignature);
  });

  it("rejects a recommendation from another tenant", async () => {
    const seed = await buildEvaluation(fixture.issueHumanId);
    const validation = await validate(seed, "missing-repro", {
      organizationId: uniqueId("other-org")
    });
    assert.equal(validation.valid, false);
    assert.equal(validation.status, "not_found");
  });

  it("rejects a changed approval fingerprint", async () => {
    const seed = await buildEvaluation(fixture.issueHumanId);
    const validation = await validate(seed, "missing-repro", {
      expectedActionFingerprint: "not-the-approved-fingerprint"
    });
    assert.equal(validation.valid, false);
    assert.equal(validation.status, "action_changed");
  });

  it("creates execution, action, and outbox atomically for human approval", async () => {
    const seed = await buildEvaluation(fixture.issueHumanId);
    const validation = await validate(seed, "missing-repro");
    const safety = safetyFor(seed, "missing-repro", "human");
    const idempotencyKey = uniqueId("human-exec");

    const created = await createPolicyExecution({
      validation,
      actorUserId: fixture.userId,
      mode: "HUMAN",
      idempotencyKey,
      safety,
      now: new Date()
    });

    humanExecution = {
      id: created.execution.id,
      idempotencyKey,
      seed
    };

    assert.equal(created.replayed, false);
    assert.equal(created.execution.status, "QUEUED");
    assert.equal(created.execution.mode, "HUMAN");
    assert.ok(created.execution.maintenanceActionId);
    assert.equal(created.action?.action, "ISSUE_ADD_LABEL");
    assert.equal(created.action?.targetNumber, 118);

    const execution = await modules.prisma.policyExecution.findUniqueOrThrow({
      where: { id: created.execution.id },
      include: { maintenanceAction: true }
    });
    assert.equal(execution.activeLockKey, executionActiveLockKey({
      repositoryId: fixture.repositoryId,
      issueId: fixture.issueHumanId,
      action: "issue.add_label"
    }));
    assert.equal(execution.dedupeKey, null);
    assert.equal(execution.approvedByUserId, fixture.userId);
    assert.ok(execution.expiresAt);

    const action = execution.maintenanceAction;
    assert.ok(action);
    assert.equal(action.status, "PENDING");
    assert.equal(action.targetIssueId, fixture.issueHumanId);
    assert.deepEqual(action.requestPayload, { label: "needs-info" });
    assert.equal(action.expectedState, "open");

    const outbox = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `action:${action.id}` }
    });
    assert.equal(outbox.status, "PENDING");
    assert.deepEqual(outbox.payload, { actionId: action.id });

    const replays = await createPolicyExecution({
      validation,
      actorUserId: fixture.userId,
      mode: "HUMAN",
      idempotencyKey,
      safety,
      now: new Date()
    });
    assert.equal(replays.replayed, true);
    assert.equal(replays.execution.id, created.execution.id);
    assert.equal(
      await modules.prisma.maintenanceAction.count({
        where: { organizationId: fixture.organizationId, targetIssueId: fixture.issueHumanId }
      }),
      1
    );
  });

  it("rejects a reused idempotency key bound to different evidence", async () => {
    const validation = await validate(humanExecution.seed, "missing-repro");
    const safety = safetyFor(humanExecution.seed, "missing-repro", "human");

    await assert.rejects(
      createPolicyExecution({
        validation: { ...validation, evaluationId: "different-evaluation" },
        actorUserId: fixture.userId,
        mode: "HUMAN",
        idempotencyKey: humanExecution.idempotencyKey,
        safety,
        now: new Date()
      }),
      /already used for a different execution/
    );

    assert.equal(
      await modules.prisma.policyExecution.count({
        where: { id: humanExecution.id }
      }),
      1
    );
  });

  it("enforces one active execution per resource and action under concurrency", async () => {
    const seed = await buildEvaluation(fixture.issueConcurrentId);
    const validation = await validate(seed, "missing-repro");
    const safety = safetyFor(seed, "missing-repro", "human");

    const results = await Promise.allSettled([
      createPolicyExecution({
        validation,
        actorUserId: fixture.userId,
        mode: "HUMAN",
        idempotencyKey: uniqueId("race-a"),
        safety,
        now: new Date()
      }),
      createPolicyExecution({
        validation,
        actorUserId: fixture.userId,
        mode: "HUMAN",
        idempotencyKey: uniqueId("race-b"),
        safety,
        now: new Date()
      })
    ]);

    assert.equal(results.filter((entry) => entry.status === "fulfilled").length, 1);
    assert.equal(results.filter((entry) => entry.status === "rejected").length, 1);

    const executions = await modules.prisma.policyExecution.findMany({
      where: {
        organizationId: fixture.organizationId,
        issueId: fixture.issueConcurrentId
      }
    });
    assert.equal(executions.length, 1);
    assert.equal(
      await modules.prisma.maintenanceAction.count({
        where: {
          organizationId: fixture.organizationId,
          targetIssueId: fixture.issueConcurrentId
        }
      }),
      1
    );

    const action = await modules.prisma.maintenanceAction.findFirstOrThrow({
      where: {
        organizationId: fixture.organizationId,
        targetIssueId: fixture.issueConcurrentId
      },
      select: { id: true }
    });
    assert.equal(
      await modules.prisma.outboxEvent.count({
        where: { dedupeKey: `action:${action.id}` }
      }),
      1
    );
  });

  it("records failed and uncertain outcomes separately and clears terminal locks", async () => {
    for (const [issueId, errorCode, status] of [
      [fixture.issueConcurrentId, "GITHUB_OUTCOME_UNKNOWN", "UNKNOWN"],
      [fixture.issueHumanId, "PERMISSION_DENIED", "FAILED"]
    ] as const) {
      const row = await modules.prisma.policyExecution.findFirstOrThrow({ where: { issueId } });
      const where = { id: row.maintenanceActionId! };
      await modules.prisma.maintenanceAction.update({ where, data: { status: "RUNNING" } });
      const running = await modules.prisma.policyExecution.findUniqueOrThrow({ where: { id: row.id } });
      assert.ok(running.activeLockKey);
      await modules.prisma.maintenanceAction.update({ where, data: { status: "FAILED", errorCode } });
      const result = await modules.prisma.policyExecution.findUniqueOrThrow({ where: { id: row.id } });
      assert.equal(result.status, status);
      assert.equal(result.activeLockKey, null);
      assert.equal(result.failureReason, errorCode);
      assert.ok(result.completedAt);
    }
  });

  it("allows automated label execution when every switch is on", async () => {
    const seed = await buildEvaluation(fixture.issueAutoId);
    const validation = await validate(seed, "auto-add-label");
    assert.equal(validation.valid, true, validation.reasons.join("; "));

    const safety = safetyFor(seed, "auto-add-label", "automated");
    assert.equal(safety.eligibility, "automatic");
    assert.equal(safety.automatic, true);

    const attempt = {
      validation, actorUserId: fixture.userId, mode: "AUTOMATED" as const,
      idempotencyKey: uniqueId("disabled"), safety, now: new Date()
    };
    await assert.rejects(createPolicyExecution({ ...attempt, dedupeKey: "arbitrary" }), /deterministic/);
    const previous = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = "production";
      await assert.rejects(createPolicyExecution(attempt), /disabled/);
    } finally {
      process.env.NODE_ENV = previous;
    }

    const created = await createPolicyExecution({
      validation,
      actorUserId: fixture.userId,
      mode: "AUTOMATED",
      idempotencyKey: uniqueId("auto-exec"),
      safety,
      now: new Date()
    });
    autoExecution = { id: created.execution.id, seed };
    assert.equal(created.execution.mode, "AUTOMATED");
    assert.equal(created.execution.status, "QUEUED");

    const row = await modules.prisma.policyExecution.findUniqueOrThrow({
      where: { id: created.execution.id }
    });
    assert.ok(row.dedupeKey);
    assert.match(row.dedupeKey, /^policy-automation:/);
  });

  it("replays an automated dedupe key after the execution becomes terminal", async () => {
    const execution = await modules.prisma.policyExecution.findUniqueOrThrow({
      where: { id: autoExecution.id }
    });
    await modules.prisma.maintenanceAction.update({
      where: { id: execution.maintenanceActionId! },
      data: { status: "SUCCEEDED", completedAt: new Date() }
    });
    const terminal = await modules.prisma.policyExecution.findUniqueOrThrow({
      where: { id: autoExecution.id }
    });
    assert.equal(terminal.status, "COMPLETED");
    assert.equal(terminal.activeLockKey, null);
    assert.ok(terminal.completedAt);

    // Same evaluation, same rule, same fingerprint: the deterministic dedupe
    // key must replay the terminal execution rather than create a second one.
    const validation = await validate(autoExecution.seed, "auto-add-label");
    const safety = safetyFor(autoExecution.seed, "auto-add-label", "automated");
    for (const change of [
      { repositoryId: "other" }, { issueId: "other" }, { policyRevisionId: "other" },
      { evidenceSignature: "other" }, { resource: { ...validation.resource!, number: 99999 } },
      { action: { ...validation.action!, requestPayload: { label: "other" } } }
    ]) {
      await assert.rejects(createPolicyExecution({
        validation: { ...validation, ...change }, actorUserId: fixture.userId,
        mode: "AUTOMATED", idempotencyKey: uniqueId("mismatch"),
        dedupeKey: execution.dedupeKey, safety, now: new Date()
      }), /identity or evidence changed|already used for a different execution/);
    }
    await assert.rejects(createPolicyExecution({
      validation, actorUserId: "different-actor", mode: "AUTOMATED",
      idempotencyKey: uniqueId("other-actor"), dedupeKey: execution.dedupeKey,
      safety, now: new Date()
    }), /already used for a different execution/);

    const replay = await createPolicyExecution({
      validation,
      actorUserId: fixture.userId,
      mode: "AUTOMATED",
      idempotencyKey: uniqueId("auto-replay"),
      safety,
      now: new Date()
    });

    assert.equal(replay.replayed, true);
    assert.equal(replay.execution.id, autoExecution.id);
    assert.equal(
      await modules.prisma.maintenanceAction.count({
        where: {
          organizationId: fixture.organizationId,
          targetIssueId: fixture.issueAutoId
        }
      }),
      1
    );
  });

  it("refuses automated execution for a non-allowlisted action", async () => {
    const seed = await buildEvaluation(fixture.issueAutoId);
    const validation = await validate(seed, "auto-close");
    assert.equal(validation.valid, true, validation.reasons.join("; "));

    const safety = safetyFor(seed, "auto-close", "automated");
    assert.equal(safety.eligibility, "blocked");
    assert.equal(safety.automatic, false);

    await assert.rejects(
      createPolicyExecution({
        validation,
        actorUserId: fixture.userId,
        mode: "AUTOMATED",
        idempotencyKey: uniqueId("auto-close"),
        safety,
        now: new Date()
      }),
      /not eligible for automation|automation allowlist/
    );

    // A forged "automatic" safety result must not bypass the persistence-layer
    // allowlist either.
    await assert.rejects(
      createPolicyExecution({
        validation,
        actorUserId: fixture.userId,
        mode: "AUTOMATED",
        idempotencyKey: uniqueId("auto-close-forged"),
        safety: {
          ...safety,
          eligibility: "automatic",
          automatic: true
        },
        now: new Date()
      }),
      /automation allowlist/
    );
  });

  it("invalidates a recommendation once the underlying evidence changes", async () => {
    const seed = await buildEvaluation(fixture.issueEvidenceId);
    const before = await validate(seed, "missing-repro");
    assert.equal(before.valid, true);

    await modules.prisma.issue.update({
      where: { id: fixture.issueEvidenceId },
      data: {
        body: "Steps to reproduce: run the app. Expected behavior: it opens. Actual behavior: it closes with websocket code 1006.",
        remoteUpdatedAt: new Date()
      }
    });

    const afterChange = await validate(seed, "missing-repro");
    assert.equal(afterChange.valid, false);
    assert.equal(afterChange.status, "not_matched");
  });

  it("invalidates a recommendation once the active policy revision changes", async () => {
    const seed = await buildEvaluation(fixture.issueHumanId);
    const newer = await seedPolicyRevision(`${POLICY}\n`);
    try {
      const validation = await validate(seed, "missing-repro");
      assert.equal(validation.valid, false);
      assert.equal(validation.status, "policy_changed");
      assert.equal(newer.revisionId === fixture.revisionId, false);
    } finally {
      await restorePolicy();
    }
  });

  it("defensively rejects a disabled or missing rule in the active revision", async () => {
    const seed = await buildEvaluation(fixture.issueHumanId);

    const disabledConfig = structuredClone(fixture.config);
    const rule = disabledConfig.rules.find((entry) => entry.id === "missing-repro")!;
    rule.enabled = false;
    await modules.prisma.policyRevision.update({
      where: { id: fixture.revisionId },
      data: { config: disabledConfig as unknown as Prisma.InputJsonValue }
    });
    try {
      const disabled = await validate(seed, "missing-repro");
      assert.equal(disabled.valid, false);
      assert.equal(disabled.status, "rule_disabled");
    } finally {
      await restorePolicy();
    }

    const missingConfig = structuredClone(fixture.config);
    missingConfig.rules = missingConfig.rules.filter(
      (entry) => entry.id !== "missing-repro"
    );
    await modules.prisma.policyRevision.update({
      where: { id: fixture.revisionId },
      data: { config: missingConfig as unknown as Prisma.InputJsonValue }
    });
    try {
      const missing = await validate(seed, "missing-repro");
      assert.equal(missing.valid, false);
      assert.equal(missing.status, "rule_missing");
    } finally {
      await restorePolicy();
    }
  });

  it("blocks execution when the installation loses issues:write", async () => {
    const seed = await buildEvaluation(fixture.issueHumanId);
    await modules.prisma.gitHubInstallation.update({
      where: { id: fixture.installationId },
      data: {
        permissions: { metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });
    try {
      const validation = await validate(seed, "missing-repro");
      assert.equal(validation.valid, false);
      assert.equal(validation.status, "blocked");
      assert.ok(validation.reasons.some((reason) => /issues: write/.test(reason)));
    } finally {
      await modules.prisma.gitHubInstallation.update({
        where: { id: fixture.installationId },
        data: {
          permissions: { issues: "write", metadata: "read" },
          permissionsUpdatedAt: new Date()
        }
      });
    }
  });

  it("rejects a stale evaluation before any fresh evidence is trusted", async () => {
    const stale = await buildEvaluation(
      fixture.issueEvidenceId,
      new Date(Date.now() - 2 * 60 * 60_000)
    );
    const validation = await validate(stale, "missing-repro");
    assert.equal(validation.valid, false);
    assert.equal(validation.status, "stale_recommendation");
  });

  it("rejects an approval bound to a different evidence signature", async () => {
    const seed = await buildEvaluation(fixture.issueHumanId);
    const validation = await validate(seed, "missing-repro", {
      expectedEvidenceSignature: "different-evidence"
    });
    assert.equal(validation.valid, false);
    assert.equal(validation.status, "evidence_changed");
  });
});
