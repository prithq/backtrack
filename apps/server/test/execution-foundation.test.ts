import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ACTION_CODES } from "@backtrack/github";

import {
  evaluateExecutionSafety,
  STAGE12_AUTOMATION_ACTION_CODES,
  type ExecutionAutomationContext,
  type ExecutionMode,
  type ExecutionSafetyInput
} from "../src/execution/actions.js";
import {
  APPROVAL_TTL_MINUTES,
  MAX_RECOMMENDATION_AGE_MINUTES,
  recommendationIsFresh,
  validateApprovalBinding
} from "../src/execution/validation.js";
import {
  POLICY_ACTION_REGISTRY
} from "../src/policy/actions.js";
import type { PolicyActionConfig, PolicyTrustLevel } from "../src/policy/schema.js";
import {
  actionFingerprint,
  actionIdempotencyKey,
  automationDedupeKey,
  executionActiveLockKey,
  policyRuleEvidenceSignature
} from "../src/policy/signature.js";

const automationOn: ExecutionAutomationContext = {
  globalEnabled: true,
  workspaceEnabled: true,
  repositoryEnabled: true,
  ruleEnabled: true,
  budgetAvailable: true,
  circuitClosed: true
};

const actionOf = (type: (typeof ACTION_CODES)[number]): PolicyActionConfig => {
  switch (type) {
    case "issue.assign":
    case "issue.unassign":
      return { type, login: "octocat" } as PolicyActionConfig;
    case "issue.add_label":
    case "issue.remove_label":
      return { type, label: "needs-info" } as PolicyActionConfig;
    default:
      return { type } as PolicyActionConfig;
  }
};

const resourceKindFor = (type: string): "issue" | "pull" =>
  type.startsWith("pull.") ? "pull" : "issue";

const safetyInput = (
  overrides: Partial<ExecutionSafetyInput> = {}
): ExecutionSafetyInput => ({
  action: actionOf("issue.add_label"),
  resourceKind: "issue",
  mode: "human",
  configuredTrust: "suggest",
  repositoryAvailable: true,
  installationActive: true,
  installationPermissions: { issues: "write" },
  policyRevisionActive: true,
  ruleEnabled: true,
  evidenceFresh: true,
  approvalValid: true,
  automation: automationOn,
  ...overrides
});

describe("stage 12 execution safety", () => {
  it("registers every existing action and nothing else", () => {
    assert.deepEqual(Object.keys(POLICY_ACTION_REGISTRY).sort(), [...ACTION_CODES].sort());
    assert.equal(ACTION_CODES.length, 8);
  });

  it("allows human approval for all eight registered actions", () => {
    for (const type of ACTION_CODES) {
      const result = evaluateExecutionSafety(
        safetyInput({
          action: actionOf(type),
          resourceKind: resourceKindFor(type)
        })
      );
      assert.equal(result.eligibility, "human_approval", type);
      assert.equal(result.automatic, false, type);
      assert.equal(result.requiresHumanApproval, true, type);
      assert.deepEqual(result.blockedReasons, [], type);
    }
  });

  it("allows only the label allowlist for automated execution", () => {
    assert.deepEqual([...STAGE12_AUTOMATION_ACTION_CODES].sort(), [
      "issue.add_label",
      "issue.remove_label"
    ]);

    for (const type of ACTION_CODES) {
      const result = evaluateExecutionSafety(
        safetyInput({
          action: actionOf(type),
          resourceKind: resourceKindFor(type),
          mode: "automated",
          configuredTrust: "act_with_undo"
        })
      );
      const expectedAutomatic = STAGE12_AUTOMATION_ACTION_CODES.includes(
        type as (typeof STAGE12_AUTOMATION_ACTION_CODES)[number]
      );
      assert.equal(result.automatic, expectedAutomatic, type);
      assert.equal(
        result.eligibility,
        expectedAutomatic ? "automatic" : "blocked",
        type
      );
    }
  });

  it("never automates act and requires a matching trust level", () => {
    for (const trust of ["act", "suggest", "observe"] as PolicyTrustLevel[]) {
      const result = evaluateExecutionSafety(
        safetyInput({ mode: "automated", configuredTrust: trust })
      );
      assert.equal(result.eligibility, "blocked", trust);
      assert.equal(result.automatic, false, trust);
      assert.ok(
        result.blockedReasons.some((reason) => /act_with_undo/.test(reason)),
        trust
      );
    }
  });

  it("blocks automated execution when any automation switch is off", () => {
    const cases: [keyof ExecutionAutomationContext, RegExp][] = [
      ["globalEnabled", /Global automation/],
      ["workspaceEnabled", /Workspace automation/],
      ["repositoryEnabled", /Repository automation/],
      ["ruleEnabled", /not enabled for this policy rule/],
      ["budgetAvailable", /budget or concurrency/],
      ["circuitClosed", /circuit breaker/]
    ];

    for (const [key, pattern] of cases) {
      const result = evaluateExecutionSafety(
        safetyInput({
          mode: "automated",
          configuredTrust: "act_with_undo",
          automation: { ...automationOn, [key]: false }
        })
      );
      assert.equal(result.eligibility, "blocked", key);
      assert.ok(result.blockedReasons.some((reason) => pattern.test(reason)), key);
    }
  });

  it("rejects human execution without a valid approval", () => {
    const result = evaluateExecutionSafety(safetyInput({ approvalValid: false }));
    assert.equal(result.eligibility, "blocked");
    assert.ok(result.blockedReasons.some((reason) => /expired|invalid/.test(reason)));
  });

  it("blocks stale, unavailable, re-scoped, or unauthorized targets", () => {
    const cases: [Partial<ExecutionSafetyInput>, RegExp][] = [
      [{ repositoryAvailable: false }, /paused, removed, or unavailable/],
      [{ installationActive: false }, /installation is not active/],
      [{ installationPermissions: { metadata: "read" } }, /issues: write/],
      [{ installationPermissions: null }, /issues: write/],
      [{ policyRevisionActive: false }, /no longer active/],
      [{ ruleEnabled: false }, /rule is disabled/],
      [{ evidenceFresh: false }, /evidence changed/]
    ];

    for (const [override, pattern] of cases) {
      const result = evaluateExecutionSafety(safetyInput(override));
      assert.equal(result.eligibility, "blocked", pattern.source);
      assert.ok(result.blockedReasons.some((reason) => pattern.test(reason)), pattern.source);
    }
  });

  it("blocks a target-type mismatch and an unregistered action", () => {
    const mismatch = evaluateExecutionSafety(
      safetyInput({ action: actionOf("pull.close"), resourceKind: "issue" })
    );
    assert.equal(mismatch.eligibility, "blocked");
    assert.ok(mismatch.blockedReasons.some((reason) => /cannot target an issue/.test(reason)));

    const unknown = evaluateExecutionSafety(
      safetyInput({ action: { type: "issue.merge" } as PolicyActionConfig })
    );
    assert.equal(unknown.registered, false);
    assert.equal(unknown.eligibility, "blocked");
    assert.equal(unknown.definition, null);
  });

  it("keeps risk, reversibility, and compensation metadata explicit", () => {
    assert.equal(POLICY_ACTION_REGISTRY["issue.add_label"].risk, "low");
    assert.equal(POLICY_ACTION_REGISTRY["issue.add_label"].automationEligible, true);
    assert.equal(POLICY_ACTION_REGISTRY["pull.close"].risk, "high");
    assert.equal(POLICY_ACTION_REGISTRY["pull.close"].automationEligible, false);

    for (const type of ACTION_CODES) {
      const definition = POLICY_ACTION_REGISTRY[type];
      assert.equal(definition.reversible, definition.compensation === "state_only", type);
      if (definition.compensation !== "none") {
        assert.ok(definition.compensationLimitations.length > 0, type);
      }
    }
  });

  it("distinguishes human and automated modes without changing the executor", () => {
    const modes: ExecutionMode[] = ["human", "automated"];
    for (const mode of modes) {
      const result = evaluateExecutionSafety(
        safetyInput({
          mode,
          configuredTrust: mode === "automated" ? "act_with_undo" : "suggest"
        })
      );
      assert.equal(result.eligibility, mode === "automated" ? "automatic" : "human_approval");
    }
  });
});

describe("execution evidence and action fingerprints", () => {
  const rule = {
    ruleId: "missing-repro",
    status: "matched",
    conditions: [
      { condition: "intelligence.contribution_quality", matched: true, detail: "missing_reproduction_steps" }
    ],
    evidenceRefs: [
      { source: "issue", ref: "issue-1", detail: "Issue 118" }
    ]
  };

  it("is deterministic and insensitive to ordering", () => {
    const reordered = {
      ...rule,
      conditions: [...rule.conditions].reverse(),
      evidenceRefs: [...rule.evidenceRefs].reverse()
    };
    assert.equal(
      policyRuleEvidenceSignature(rule),
      policyRuleEvidenceSignature(reordered)
    );
    assert.match(policyRuleEvidenceSignature(rule), /^[a-f0-9]{64}$/);
  });

  it("changes when rule evidence or status changes", () => {
    const base = policyRuleEvidenceSignature(rule);
    assert.notEqual(
      base,
      policyRuleEvidenceSignature({ ...rule, status: "insufficient_evidence" })
    );
    assert.notEqual(
      base,
      policyRuleEvidenceSignature({
        ...rule,
        conditions: [{ ...rule.conditions[0]!, detail: "changed" }]
      })
    );
    assert.notEqual(
      base,
      policyRuleEvidenceSignature({
        ...rule,
        evidenceRefs: [{ ...rule.evidenceRefs[0]!, detail: "changed" }]
      })
    );
  });

  it("binds an action fingerprint to every target and parameter", () => {
    const input = {
      evaluationId: "eval-1",
      policyRevisionId: "rev-1",
      issueId: "issue-1",
      action: "issue.add_label",
      targetType: "issue",
      login: null,
      label: "needs-info",
      expectedState: "open",
      expectedUpdatedAt: "2026-12-15T12:00:00.000Z"
    };
    const base = actionFingerprint(input);
    assert.equal(base, actionFingerprint({ ...input }));

    const variants: Partial<typeof input>[] = [
      { evaluationId: "eval-2" },
      { policyRevisionId: "rev-2" },
      { issueId: "issue-2" },
      { action: "issue.remove_label" },
      { targetType: "pull_request" },
      { login: "octocat" },
      { label: "bug" },
      { expectedState: "closed" },
      { expectedUpdatedAt: "2026-12-15T12:00:01.000Z" }
    ];
    for (const variant of variants) {
      assert.notEqual(base, actionFingerprint({ ...input, ...variant }), JSON.stringify(variant));
    }
  });

  it("derives stable idempotency, dedupe, and lock keys", () => {
    assert.equal(actionIdempotencyKey("exec-1"), "policy-execution:exec-1");
    assert.equal(
      executionActiveLockKey({ repositoryId: "repo", issueId: "issue", action: "issue.add_label" }),
      "policy-active:repo:issue:issue.add_label"
    );
    assert.equal(
      automationDedupeKey({
        evaluationId: "eval",
        ruleId: "rule",
        actionFingerprint: "fingerprint"
      }),
      "policy-automation:eval:rule:fingerprint"
    );
  });
});

describe("approval binding and freshness", () => {
  const now = new Date("2026-12-15T12:00:00.000Z");

  const binding = (overrides: Partial<Parameters<typeof validateApprovalBinding>[0]> = {}) => ({
    approvedAt: new Date(now.getTime() - 60_000),
    expiresAt: new Date(now.getTime() + APPROVAL_TTL_MINUTES * 60_000),
    now,
    expectedActionFingerprint: "fp",
    actualActionFingerprint: "fp",
    expectedEvidenceSignature: "ev",
    actualEvidenceSignature: "ev",
    expectedPolicyRevisionId: "rev",
    activePolicyRevisionId: "rev",
    ...overrides
  });

  it("accepts a matching, unexpired approval", () => {
    const result = validateApprovalBinding(binding());
    assert.equal(result.valid, true);
    assert.deepEqual(result.reasons, []);
  });

  it("rejects missing, expired, and future approvals", () => {
    assert.equal(
      validateApprovalBinding(binding({ approvedAt: null, expiresAt: null })).valid,
      false
    );
    assert.equal(
      validateApprovalBinding(binding({ expiresAt: new Date(now.getTime()) })).valid,
      false
    );
    assert.equal(
      validateApprovalBinding(binding({ approvedAt: new Date(now.getTime() + 1) })).valid,
      false
    );
  });

  it("rejects changed action, evidence, or policy revision", () => {
    const cases: Partial<Parameters<typeof validateApprovalBinding>[0]>[] = [
      { actualActionFingerprint: "different" },
      { actualEvidenceSignature: "different" },
      { activePolicyRevisionId: "different" },
      { expectedActionFingerprint: null },
      { expectedEvidenceSignature: null },
      { expectedPolicyRevisionId: null }
    ];
    for (const override of cases) {
      const result = validateApprovalBinding(binding(override));
      assert.equal(result.valid, false, JSON.stringify(override));
      assert.ok(result.reasons.length > 0);
    }
  });

  it("treats only recent, non-future evaluations as fresh", () => {
    assert.equal(recommendationIsFresh(now, now), true);
    assert.equal(
      recommendationIsFresh(
        new Date(now.getTime() - MAX_RECOMMENDATION_AGE_MINUTES * 60_000),
        now
      ),
      true
    );
    assert.equal(
      recommendationIsFresh(
        new Date(now.getTime() - MAX_RECOMMENDATION_AGE_MINUTES * 60_000 - 1),
        now
      ),
      false
    );
    assert.equal(recommendationIsFresh(new Date(now.getTime() + 1), now), false);
  });
});
