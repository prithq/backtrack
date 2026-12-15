import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AUTONOMOUS_EXECUTION_ENABLED,
  POLICY_ACTION_REGISTRY,
  evaluateActionSafety,
  type PolicyActionDefinition
} from "../src/policy/actions.js";
import { evaluatePolicy } from "../src/policy/evaluator.js";
import { parsePolicyYaml, policyContentHash } from "../src/policy/schema.js";
import type {
  PolicyEvaluationInput,
  PolicyIntelligenceInput,
  PolicyResourceInput
} from "../src/policy/types.js";

const baseYaml = `version: 1
mode: shadow
defaults:
  trust: observe
rules:
  - id: incomplete-bug
    description: Identify incomplete bug reports
    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
    trust: suggest
    action:
      type: issue.add_label
      label: needs-info
`;

const configOf = (yaml: string) => {
  const parsed = parsePolicyYaml(yaml);
  assert.equal(parsed.valid, true, JSON.stringify(parsed.errors));
  return parsed.config!;
};

const resource = (overrides: Partial<PolicyResourceInput> = {}): PolicyResourceInput => ({
  id: "issue-1",
  kind: "issue",
  number: 118,
  title: "Reconnect loop after sleep",
  htmlUrl: "https://github.com/acme/core/issues/118",
  state: "OPEN",
  labels: ["bug"],
  ...overrides
});

const intelligence = (
  overrides: Partial<PolicyIntelligenceInput> = {}
): PolicyIntelligenceInput => ({
  qualityAvailable: true,
  qualityFindings: [
    {
      code: "missing_reproduction_steps",
      confidence: "high",
      status: "open"
    }
  ],
  qualityStatus: "needs_clarification",
  stalenessAvailable: true,
  stalenessState: "waiting_for_maintainer",
  stalenessConfidence: "high",
  waitingSinceDays: 20,
  relationshipsAvailable: true,
  relationships: [],
  ...overrides
});

const input = (
  overrides: Partial<PolicyEvaluationInput> = {}
): PolicyEvaluationInput => ({
  policy: configOf(baseYaml),
  revision: {
    id: "rev-1",
    contentSha: policyContentHash(baseYaml),
    commitSha: "abc123",
    schemaVersion: 1
  },
  resource: resource(),
  intelligence: intelligence(),
  installationPermissions: { issues: "write" },
  repositoryAvailable: true,
  installationActive: true,
  now: new Date("2026-12-15T12:00:00.000Z"),
  ...overrides
});

describe("policy configuration validation", () => {
  it("accepts a valid shadow policy", () => {
    const result = parsePolicyYaml(baseYaml);
    assert.equal(result.valid, true);
    assert.equal(result.config?.mode, "shadow");
    assert.equal(result.config?.rules.length, 1);
    assert.equal(result.config?.rules[0]?.trust, "suggest");
    assert.equal(result.config?.rules[0]?.action?.type, "issue.add_label");
  });

  it("rejects invalid YAML", () => {
    const result = parsePolicyYaml("version: 1\nmode: [shadow\n");
    assert.equal(result.valid, false);
    assert.equal(result.errors[0]?.code, "INVALID_YAML");
  });

  it("rejects an unsupported schema version", () => {
    const result = parsePolicyYaml(baseYaml.replace("version: 1", "version: 2"));
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.path === "version"));
  });

  it("rejects duplicate rule ids", () => {
    const yaml = `${baseYaml}
  - id: incomplete-bug
    description: Duplicate
    when:
      intelligence:
        type: waiting_context
        state: waiting_for_review
`;
    const result = parsePolicyYaml(yaml);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => /Duplicate rule id/.test(error.message)));
  });

  it("rejects unknown condition types", () => {
    const yaml = baseYaml.replace("type: contribution_quality", "type: sentiment");
    const result = parsePolicyYaml(yaml);
    assert.equal(result.valid, false);
  });

  it("rejects unknown trust levels", () => {
    const yaml = baseYaml.replace("trust: suggest", "trust: auto");
    const result = parsePolicyYaml(yaml);
    assert.equal(result.valid, false);
  });

  it("rejects unregistered action identifiers", () => {
    const yaml = baseYaml.replace("type: issue.add_label", "type: issue.merge");
    const result = parsePolicyYaml(yaml);
    assert.equal(result.valid, false);
  });

  it("rejects missing required fields", () => {
    const result = parsePolicyYaml("version: 1\nmode: shadow\nrules:\n  - id: x\n");
    assert.equal(result.valid, false);
  });

  it("rejects action payloads that do not match the action", () => {
    const yaml = baseYaml.replace(
      "type: issue.add_label\n      label: needs-info",
      "type: issue.assign"
    );
    const result = parsePolicyYaml(yaml);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => /requires a login/.test(error.message)));
  });

  it("rejects oversized configuration", () => {
    const result = parsePolicyYaml(`version: 1\nmode: shadow\nrules: []\n${"x".repeat(70_000)}`);
    assert.equal(result.valid, false);
    assert.equal(result.errors[0]?.code, "FILE_TOO_LARGE");
  });

  it("rejects excessive rule count", () => {
    const rules = Array.from(
      { length: 51 },
      (_, index) => `  - id: rule-${index}
    description: Rule ${index}
    when:
      intelligence:
        type: waiting_context
        state: waiting_for_review
`
    ).join("");
    const result = parsePolicyYaml(`version: 1\nmode: shadow\nrules:\n${rules}`);
    assert.equal(result.valid, false);
  });

  it("rejects excessive nesting", () => {
    const nested = "a:\n  b:\n    c:\n      d:\n        e:\n          f:\n            g:\n              h:\n                i: 1\n";
    const result = parsePolicyYaml(`version: 1\nmode: shadow\nrules: []\n${nested}`);
    assert.equal(result.valid, false);
    assert.ok(result.errors.some((error) => error.code === "EXCESSIVE_DEPTH"));
  });

  it("rejects aliases, merge keys, and custom tags", () => {
    const alias = parsePolicyYaml("version: 1\nmode: shadow\na: &x 1\nb: *x\n");
    assert.equal(alias.valid, false);

    const merge = parsePolicyYaml("version: 1\nmode: shadow\nbase: &b {a: 1}\nobj: {<<: *b}\n");
    assert.equal(merge.valid, false);

    const tag = parsePolicyYaml("version: 1\nmode: shadow\nrules: []\nx: !custom value\n");
    assert.equal(tag.valid, false);
  });

  it("rejects an empty file", () => {
    const result = parsePolicyYaml("   \n");
    assert.equal(result.valid, false);
    assert.equal(result.errors[0]?.code, "EMPTY_POLICY");
  });
});

describe("deterministic policy evaluation", () => {
  it("matches a contribution-quality finding and simulates an approval-required action", () => {
    const result = evaluatePolicy(input());
    assert.equal(result.results.length, 1);
    const rule = result.results[0]!;
    assert.equal(rule.status, "matched");
    assert.equal(rule.matched, true);
    assert.equal(rule.configuredTrust, "suggest");
    assert.equal(rule.effectivePermission, "suggest");
    assert.equal(rule.executionEligibility, "maintainer_approval");
    assert.equal(rule.simulated, true);
    assert.equal(rule.executed, false);
    assert.equal(rule.proposedAction?.type, "issue.add_label");
    assert.ok(rule.evidenceRefs.some((ref) => ref.source === "quality"));
  });

  it("does not match when the finding is absent", () => {
    const result = evaluatePolicy(
      input({ intelligence: intelligence({ qualityFindings: [] }) })
    );
    assert.equal(result.results[0]!.status, "not_matched");
    assert.equal(result.results[0]!.effectivePermission, "observe");
    assert.equal(result.results[0]!.proposedAction, null);
  });

  it("keeps missing evidence unknown instead of treating it as negative", () => {
    const result = evaluatePolicy(
      input({
        intelligence: intelligence({ qualityAvailable: false, qualityFindings: [] })
      })
    );
    assert.equal(result.results[0]!.status, "insufficient_evidence");
    assert.equal(result.results[0]!.matched, false);
    assert.equal(result.results[0]!.executionEligibility, "none");
  });

  it("evaluates waiting context with an explicit age threshold", () => {
    const yaml = `version: 1
mode: shadow
rules:
  - id: stale-review
    description: Waiting for review after 14 days
    when:
      intelligence:
        type: waiting_context
        state: waiting_for_maintainer
        inactive_days: 14
    trust: suggest
`;
    const result = evaluatePolicy(input({ policy: configOf(yaml) }));
    assert.equal(result.results[0]!.status, "matched");

    const below = evaluatePolicy(
      input({
        policy: configOf(yaml),
        intelligence: intelligence({
          stalenessState: "waiting_for_review",
          waitingSinceDays: 9
        })
      })
    );
    assert.equal(below.results[0]!.status, "not_matched");
  });

  it("evaluates relationship evidence", () => {
    const yaml = `version: 1
mode: shadow
rules:
  - id: duplicate
    description: Potential duplicate
    when:
      intelligence:
        type: relationship
        relationship: potential_duplicate
    trust: suggest
`;
    const result = evaluatePolicy(
      input({
        policy: configOf(yaml),
        intelligence: intelligence({
          relationships: [
            {
              key: "relationship:issue-2",
              type: "potential_duplicate",
              confidence: "high",
              status: "suggested"
            }
          ]
        })
      })
    );
    assert.equal(result.results[0]!.status, "matched");
    assert.ok(result.results[0]!.evidenceRefs.some((ref) => ref.source === "relationship"));
  });

  it("supports multiple matching rules and surfaces conflicting actions", () => {
    const yaml = `version: 1
mode: shadow
rules:
  - id: label
    description: Add a label
    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
    trust: suggest
    action:
      type: issue.add_label
      label: needs-info
  - id: close
    description: Close the issue
    when:
      intelligence:
        type: contribution_quality
        finding: missing_reproduction_steps
    trust: observe
    action:
      type: issue.close
`;
    const result = evaluatePolicy(input({ policy: configOf(yaml) }));
    assert.equal(result.matchedCount, 2);
    assert.deepEqual(result.conflict?.actions.sort(), ["issue.add_label", "issue.close"]);
    assert.equal(result.results.find((rule) => rule.ruleId === "close")!.simulated, false);
  });

  it("is deterministic and uses the supplied timestamp", () => {
    const first = evaluatePolicy(input());
    const second = evaluatePolicy(input());
    assert.deepEqual(first, second);
    assert.equal(first.evaluatedAt, "2026-12-15T12:00:00.000Z");
    assert.equal(first.executed, false);
  });

  it("does not evaluate a disabled rule", () => {
    const yaml = baseYaml.replace("    trust: suggest", "    enabled: false\n    trust: suggest");
    const result = evaluatePolicy(input({ policy: configOf(yaml) }));
    assert.equal(result.results[0]!.status, "disabled");
    assert.equal(result.results[0]!.matched, false);
    assert.equal(result.executed, false);
  });

  it("keeps a different policy revision on every result", () => {
    const result = evaluatePolicy(
      input({
        revision: {
          id: "rev-2",
          contentSha: "sha-2",
          commitSha: "def456",
          schemaVersion: 1
        }
      })
    );
    assert.equal(result.results[0]!.policyRevisionId, "rev-2");
  });
});

describe("trust and hard safety constraints", () => {
  const action = {
    type: "issue.close" as const
  };

  const safety = (
    overrides: Partial<Parameters<typeof evaluateActionSafety>[0]> = {}
  ) =>
    evaluateActionSafety({
      action,
      resourceKind: "issue",
      mode: "shadow",
      configuredTrust: "suggest",
      installationPermissions: { issues: "write" },
      repositoryAvailable: true,
      installationActive: true,
      ...overrides
    });

  it("observe never produces an executable/approval-ready action", () => {
    const result = safety({ configuredTrust: "observe" });
    assert.equal(result.effectivePermission, "observe");
    assert.equal(result.executionEligibility, "none");
    assert.equal(result.humanApprovalRequired, true);
  });

  it("suggest requires approval and never executes", () => {
    const result = safety({ configuredTrust: "suggest" });
    assert.equal(result.effectivePermission, "suggest");
    assert.equal(result.executionEligibility, "maintainer_approval");
    assert.equal(result.automaticExecutionSupported, false);
    assert.equal(result.humanApprovalRequired, true);
  });

  it("act and act_with_undo are capped at suggest in Stage 11", () => {
    for (const trust of ["act", "act_with_undo"] as const) {
      const result = safety({ configuredTrust: trust });
      assert.equal(result.effectivePermission, "suggest");
      assert.equal(result.executionEligibility, "maintainer_approval");
      assert.ok(
        result.blockedReasons.some((reason) => /Automatic execution is not enabled/.test(reason))
      );
    }
    assert.equal(AUTONOMOUS_EXECUTION_ENABLED, false);
  });

  it("blocks unregistered actions", () => {
    const result = evaluateActionSafety({
      action: { type: "issue.merge" } as never,
      resourceKind: "issue",
      mode: "shadow",
      configuredTrust: "act",
      installationPermissions: { issues: "write" },
      repositoryAvailable: true,
      installationActive: true
    });
    assert.equal(result.registered, false);
    assert.equal(result.executionEligibility, "blocked");
  });

  it("blocks actions the resource type cannot support", () => {
    const result = evaluateActionSafety({
      action: { type: "pull.close" },
      resourceKind: "issue",
      mode: "shadow",
      configuredTrust: "suggest",
      installationPermissions: { issues: "write" },
      repositoryAvailable: true,
      installationActive: true
    });
    assert.equal(result.targetSupported, false);
    assert.equal(result.executionEligibility, "blocked");
  });

  it("blocks actions without the existing GitHub permission", () => {
    const result = safety({ installationPermissions: { metadata: "read" } });
    assert.equal(result.permissionGranted, false);
    assert.equal(result.effectivePermission, "observe");
    assert.equal(result.executionEligibility, "blocked");
  });

  it("blocks actions in unavailable repositories or installations", () => {
    assert.equal(
      safety({ repositoryAvailable: false }).executionEligibility,
      "blocked"
    );
    assert.equal(
      safety({ installationActive: false }).executionEligibility,
      "blocked"
    );
  });

  it("blocks an irreversible action from act_with_undo", () => {
    const original = POLICY_ACTION_REGISTRY["issue.close"];
    POLICY_ACTION_REGISTRY["issue.close"] = {
      ...original,
      reversible: false,
      undoAvailable: false,
      safetyClass: "irreversible_write"
    } as PolicyActionDefinition;

    try {
      const result = safety({ configuredTrust: "act_with_undo" });
      assert.ok(result.blockedReasons.some((reason) => /safe undo/.test(reason)));
      assert.equal(result.humanApprovalRequired, true);
    } finally {
      POLICY_ACTION_REGISTRY["issue.close"] = original;
    }
  });

  it("does not permit an action when the policy mode is disabled", () => {
    const result = safety({ mode: "disabled" });
    assert.equal(result.executionEligibility, "blocked");
    assert.ok(result.blockedReasons.some((reason) => /disabled/.test(reason)));
  });
});
