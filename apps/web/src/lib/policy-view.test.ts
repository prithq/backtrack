import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import PolicyError from "../app/(app)/[workspace]/repositories/[repo]/policy/error";
import PolicyLoading from "../app/(app)/[workspace]/repositories/[repo]/policy/loading";
import { PolicyEvaluations } from "../components/policy/policy-evaluations";
import { PolicyRules } from "../components/policy/policy-rules";
import type {
  PolicyEvaluation,
  PolicyEvaluationPage,
  PolicyRuleResult,
  PolicyRuleSummary
} from "./api/types";

const rule = (overrides: Partial<PolicyRuleSummary> = {}): PolicyRuleSummary => ({
  id: "incomplete-bug",
  description: "Identify incomplete bug reports",
  enabled: true,
  trust: "suggest",
  condition: "Contribution quality: missing_reproduction_steps",
  action: { type: "issue.add_label", label: "Add label", login: null },
  ...overrides
});

const result = (overrides: Partial<PolicyRuleResult> = {}): PolicyRuleResult => ({
  ruleId: "incomplete-bug",
  description: "Identify incomplete bug reports",
  enabled: true,
  index: 0,
  status: "matched",
  matched: true,
  conditions: [
    {
      condition: "intelligence.contribution_quality",
      matched: true,
      detail: 'Open "missing_reproduction_steps" finding matched at high confidence.'
    }
  ],
  evidenceRefs: [
    {
      source: "quality",
      ref: "missing_reproduction_steps",
      detail: "Contribution-quality finding: missing_reproduction_steps (high confidence)."
    }
  ],
  configuredTrust: "suggest",
  effectivePermission: "suggest",
  executionEligibility: "maintainer_approval",
  proposedAction: {
    type: "issue.add_label",
    label: "Add label",
    login: null,
    target: "needs-info"
  },
  actionSafety: {
    registered: true,
    permissionGranted: true,
    targetSupported: true,
    reversible: true,
    automaticExecutionSupported: false,
    humanApprovalRequired: true,
    effectivePermission: "suggest",
    executionEligibility: "maintainer_approval",
    blockedReasons: [],
    simulationOnly: true
  },
  simulated: true,
  executed: false,
  blockedReasons: [],
  reason: "The rule matched. A recommendation is simulated and requires maintainer approval.",
  policyRevisionId: "rev-1",
  policySchemaVersion: 1,
  ...overrides
});

const evaluation = (overrides: Partial<PolicyEvaluation> = {}): PolicyEvaluation => ({
  id: "eval-1",
  runId: "run-1",
  evaluatedAt: "2026-12-15T12:00:00.000Z",
  resource: {
    id: "issue-118",
    kind: "issue",
    number: 118,
    title: "Crash on startup",
    htmlUrl: "https://github.com/acme/core/issues/118"
  },
  policyRevision: {
    id: "rev-1",
    contentSha: "abc",
    commitSha: "def",
    schemaVersion: 1
  },
  status: "evaluated",
  matched: true,
  simulated: true,
  executed: false,
  rulesEvaluated: 1,
  matchedCount: 1,
  insufficientCount: 0,
  rules: [result()],
  ...overrides
});

const page = (items: PolicyEvaluation[]): PolicyEvaluationPage => ({
  items,
  total: items.length,
  limit: 20,
  offset: 0,
  hasMore: false,
  run: {
    id: "run-1",
    repositoryId: "repo-1",
    policyRevision: {
      id: "rev-1",
      contentSha: "abc",
      commitSha: "def",
      schemaVersion: 1
    },
    trigger: "manual",
    status: "completed",
    evaluatedCount: items.length,
    matchedCount: items.filter((item) => item.matched).length,
    simulatedCount: items.filter((item) => item.simulated).length,
    blockedCount: 0,
    error: null,
    startedAt: "2026-12-15T12:00:00.000Z",
    completedAt: "2026-12-15T12:00:01.000Z"
  },
  summary: {
    scope: "latest_run",
    runId: "run-1",
    evaluated: items.length,
    matched: items.filter((item) => item.matched).length,
    insufficient: 0,
    blocked: 0,
    simulated: items.filter((item) => item.simulated).length,
    executed: 0
  }
});

describe("policy presentation", () => {
  it("renders rule conditions and caps act-level trust at suggest", () => {
    const html = renderToStaticMarkup(
      createElement(PolicyRules, {
        status: "valid",
        rules: [
          rule(),
          rule({
            id: "auto-close",
            description: "Auto close",
            trust: "act",
            condition: "Waiting context: waiting_for_review",
            action: { type: "pull.close", label: "Close pull request", login: null }
          })
        ]
      })
    );

    assert.match(html, /Contribution quality: missing_reproduction_steps/);
    assert.match(html, /Capped at suggest in shadow mode/);
    assert.match(html, /Automatic execution is not enabled/);
    assert.match(html, /No GitHub action|Never executes automatically/);
  });

  it("renders an empty evaluation state", () => {
    const html = renderToStaticMarkup(createElement(PolicyEvaluations, { page: page([]) }));
    assert.match(html, /No shadow evaluation has been recorded yet/);
    assert.match(html, /Nothing is written to GitHub/);
  });

  it("distinguishes simulated recommendations from executed actions", () => {
    const html = renderToStaticMarkup(
      createElement(PolicyEvaluations, { page: page([evaluation()]) })
    );

    assert.match(html, /Latest run:/);
    assert.match(html, /1 simulated/);
    assert.match(html, /0 executed/);
    assert.match(html, /Simulated only/);
    assert.match(html, /No GitHub action was executed/);
    assert.doesNotMatch(html, /executed: true|Action executed/);
  });

  it("renders policy loading and safe error states", () => {
    const loading = renderToStaticMarkup(createElement(PolicyLoading));
    assert.match(loading, /aria-busy="true"/);
    assert.match(loading, /Loading policy/);

    const error = renderToStaticMarkup(
      createElement(PolicyError, {
        error: new Error("failed"),
        retry: () => undefined
      })
    );
    assert.match(error, /The policy could not be read/);
    assert.match(error, /no GitHub action was performed/);
  });

  it("shows blocked safety reasons without presenting them as execution", () => {
    const html = renderToStaticMarkup(
      createElement(PolicyEvaluations, {
        page: page([
          evaluation({
            matched: true,
            simulated: false,
            rules: [
              result({
                status: "blocked",
                effectivePermission: "observe",
                executionEligibility: "blocked",
                simulated: false,
                blockedReasons: [
                  "Automatic execution is not enabled in Stage 11. The recommendation requires maintainer approval."
                ],
                reason: "The rule matched, but the action is not permitted by the safety layer."
              })
            ]
          })
        ])
      })
    );

    assert.match(html, /Blocked by safety/);
    assert.match(html, /Automatic execution is not enabled/);
    assert.match(html, /No action would run/);
    assert.match(html, /No GitHub action was executed/);
  });
});

it("distinguishes unavailable history from an empty evaluation list", () => {
  const html = renderToStaticMarkup(createElement(PolicyEvaluations, {page:null}));
  assert.match(html,/history is unavailable/);
  assert.doesNotMatch(html,/No shadow evaluation/);
});
