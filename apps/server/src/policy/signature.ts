import { createHash } from "node:crypto";

import type { PolicyEvidenceRef, PolicyRuleResult } from "./types.js";

/**
 * Stable fingerprints used to bind an approval or automated execution to one
 * exact recommendation. These are hashes of normalized, trusted server values;
 * they are never accepted from the browser as authority.
 */

const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, entry]) => [key, stableValue(entry)])
    );
  }
  return value;
};

const digest = (value: unknown): string =>
  createHash("sha256")
    .update(JSON.stringify(stableValue(value)))
    .digest("hex");

export interface PolicyRuleEvidenceInput {
  ruleId: string;
  status: string;
  conditions: { condition: string; matched: boolean | null; detail: string }[];
  evidenceRefs: PolicyEvidenceRef[];
}

/**
 * Evidence signature for one evaluated rule. It covers the rule, match state,
 * condition details, and evidence references. Policy revision and action
 * parameters are bound separately.
 */
export const policyRuleEvidenceSignature = (
  input: PolicyRuleEvidenceInput | PolicyRuleResult
): string =>
  digest({
    ruleId: input.ruleId,
    status: input.status,
    conditions: [...input.conditions]
      .map((entry) => ({
        condition: entry.condition,
        matched: entry.matched,
        detail: entry.detail
      }))
      .sort((a, b) => a.condition.localeCompare(b.condition)),
    evidenceRefs: [...input.evidenceRefs]
      .map((entry) => ({
        source: entry.source,
        ref: entry.ref,
        detail: entry.detail
      }))
      .sort(
        (a, b) =>
          a.source.localeCompare(b.source) ||
          a.ref.localeCompare(b.ref) ||
          a.detail.localeCompare(b.detail)
      )
  });

export interface ActionFingerprintInput {
  evaluationId: string;
  policyRevisionId: string;
  issueId: string;
  action: string;
  targetType: string;
  login?: string | null;
  label?: string | null;
  expectedState?: string | null;
  expectedUpdatedAt?: string | null;
}

/** Exact action and target binding. Any parameter or target change invalidates it. */
export const actionFingerprint = (input: ActionFingerprintInput): string =>
  digest({
    version: 1,
    evaluationId: input.evaluationId,
    policyRevisionId: input.policyRevisionId,
    issueId: input.issueId,
    action: input.action,
    targetType: input.targetType,
    login: input.login ?? null,
    label: input.label ?? null,
    expectedState: input.expectedState ?? null,
    expectedUpdatedAt: input.expectedUpdatedAt ?? null
  });

/** Stable action idempotency key derived from an execution identity. */
export const actionIdempotencyKey = (policyExecutionId: string): string =>
  `policy-execution:${policyExecutionId}`;

/** Future automation dedupe key for one evaluation/rule/action. */
export const automationDedupeKey = (input: {
  evaluationId: string;
  ruleId: string;
  actionFingerprint: string;
}): string =>
  `policy-automation:${input.evaluationId}:${input.ruleId}:${input.actionFingerprint}`;

/** Active lock key preventing concurrent execution of one resource/action. */
export const executionActiveLockKey = (input: {
  repositoryId: string;
  issueId: string;
  action: string;
}): string => `policy-active:${input.repositoryId}:${input.issueId}:${input.action}`;
