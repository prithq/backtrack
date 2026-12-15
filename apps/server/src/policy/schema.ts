import { createHash } from "node:crypto";

import { parseDocument } from "yaml";
import { z } from "zod";

import { ACTION_CODES } from "@backtrack/github";

/**
 * Policy-as-code schema for `.backtrack.yml`.
 *
 * The file is untrusted input. Parsing is deliberately limited to core YAML
 * scalars/maps/sequences: no aliases, no merge keys, no custom tags. Validation
 * is strict, bounded, and fails closed.
 */

export const POLICY_SCHEMA_VERSION = 1;
export const POLICY_MAX_BYTES = 64 * 1024;
export const POLICY_MAX_RULES = 50;
export const POLICY_MAX_DEPTH = 8;
export const POLICY_VALIDATION_VERSION = "policy/v1";

export const POLICY_MODES = ["shadow", "disabled"] as const;
export type PolicyMode = (typeof POLICY_MODES)[number];

export const POLICY_TRUST_LEVELS = [
  "observe",
  "suggest",
  "act_with_undo",
  "act"
] as const;
export type PolicyTrustLevel = (typeof POLICY_TRUST_LEVELS)[number];

export const QUALITY_FINDING_CODES = [
  "missing_description",
  "missing_reproduction_steps",
  "missing_expected_behavior",
  "missing_actual_behavior",
  "missing_environment",
  "missing_error_details",
  "missing_motivation",
  "missing_desired_behavior",
  "empty_description",
  "missing_change_summary",
  "missing_testing_information",
  "undocumented_breaking_change",
  "missing_linked_issue"
] as const;
export type QualityFindingCode = (typeof QUALITY_FINDING_CODES)[number];

export const STALENESS_STATES = [
  "waiting_for_maintainer",
  "waiting_for_contributor",
  "waiting_for_review",
  "blocked",
  "awaiting_information",
  "potentially_abandoned",
  "recently_active",
  "exempt",
  "resolved",
  "unknown"
] as const;

export const RELATIONSHIP_TYPES = [
  "potential_duplicate",
  "same_underlying_bug",
  "related",
  "possible_resolution",
  "follow_up"
] as const;

export const CONFIDENCE_LEVELS = ["high", "moderate", "low"] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

const ruleIdSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(
    /^[a-z0-9][a-z0-9-]*$/,
    "Rule ids must be lower-case letters, numbers, and hyphens"
  );

const confidenceSchema = z.enum(CONFIDENCE_LEVELS);

const intelligenceConditionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("contribution_quality"),
      finding: z.enum(QUALITY_FINDING_CODES),
      min_confidence: confidenceSchema.optional()
    })
    .strict(),
  z
    .object({
      type: z.literal("waiting_context"),
      state: z.enum(STALENESS_STATES),
      inactive_days: z.coerce.number().int().min(0).max(3_650).optional(),
      min_confidence: confidenceSchema.optional()
    })
    .strict(),
  z
    .object({
      type: z.literal("relationship"),
      relationship: z.enum(RELATIONSHIP_TYPES),
      min_confidence: confidenceSchema.optional()
    })
    .strict()
]);

const resourceConditionSchema = z
  .object({
    kind: z.enum(["issue", "pull"]).optional(),
    labels_any: z
      .array(z.string().trim().min(1).max(100))
      .max(10)
      .optional()
  })
  .strict();

const actionSchema = z
  .object({
    type: z.enum(ACTION_CODES),
    login: z
      .string()
      .min(1)
      .max(39)
      .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/, "Invalid GitHub login")
      .optional(),
    label: z.string().trim().min(1).max(100).optional()
  })
  .strict();

const ruleSchema = z
  .object({
    id: ruleIdSchema,
    description: z.string().trim().min(1).max(300),
    enabled: z.boolean().default(true),
    when: z
      .object({
        intelligence: intelligenceConditionSchema,
        resource: resourceConditionSchema.optional()
      })
      .strict(),
    trust: z.enum(POLICY_TRUST_LEVELS).optional(),
    action: actionSchema.optional()
  })
  .strict()
  .superRefine((rule, ctx) => {
    if (!rule.action) return;
    const type = rule.action.type;
    const needsLogin = type === "issue.assign" || type === "issue.unassign";
    const needsLabel =
      type === "issue.add_label" || type === "issue.remove_label";

    if (needsLogin && !rule.action.login) {
      ctx.addIssue({
        code: "custom",
        path: ["action", "login"],
        message: `${type} requires a login`
      });
    }
    if (!needsLogin && rule.action.login) {
      ctx.addIssue({
        code: "custom",
        path: ["action", "login"],
        message: "login is only valid for assign/unassign actions"
      });
    }
    if (needsLabel && !rule.action.label) {
      ctx.addIssue({
        code: "custom",
        path: ["action", "label"],
        message: `${type} requires a label`
      });
    }
    if (!needsLabel && rule.action.label) {
      ctx.addIssue({
        code: "custom",
        path: ["action", "label"],
        message: "label is only valid for add/remove label actions"
      });
    }
  });

export const policyConfigSchema = z
  .object({
    version: z.literal(POLICY_SCHEMA_VERSION),
    mode: z.enum(POLICY_MODES),
    defaults: z
      .object({
        trust: z.enum(POLICY_TRUST_LEVELS).default("observe")
      })
      .strict()
      .optional(),
    rules: z.array(ruleSchema).max(POLICY_MAX_RULES).default([])
  })
  .strict()
  .superRefine((policy, ctx) => {
    const seen = new Set<string>();
    for (const [index, rule] of policy.rules.entries()) {
      if (seen.has(rule.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["rules", index, "id"],
          message: `Duplicate rule id "${rule.id}"`
        });
      }
      seen.add(rule.id);
    }
  });

export type PolicyActionConfig = z.infer<typeof actionSchema>;
export type PolicyRuleConfig = z.infer<typeof ruleSchema>;
export type PolicyConfig = z.infer<typeof policyConfigSchema>;

export interface PolicyValidationIssue {
  path: string;
  message: string;
  code: string;
}

export interface PolicyValidationResult {
  valid: boolean;
  config: PolicyConfig | null;
  errors: PolicyValidationIssue[];
}

const empty = (message: string, code = "INVALID_POLICY"): PolicyValidationResult => ({
  valid: false,
  config: null,
  errors: [{ path: "policy", message, code }]
});

const depthOf = (value: unknown, depth = 1): number => {
  if (Array.isArray(value)) {
    return (value as unknown[]).reduce<number>(
      (max, entry) => Math.max(max, depthOf(entry, depth + 1)),
      depth
    );
  }
  if (value !== null && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).reduce<number>(
      (max, entry) => Math.max(max, depthOf(entry, depth + 1)),
      depth
    );
  }
  return depth;
};

export const policyContentHash = (source: string): string =>
  createHash("sha256").update(source).digest("hex");

export const parsePolicyYaml = (source: string): PolicyValidationResult => {
  if (Buffer.byteLength(source, "utf8") > POLICY_MAX_BYTES) {
    return empty(
      `Policy file exceeds the ${Math.floor(POLICY_MAX_BYTES / 1024)} KB limit`,
      "FILE_TOO_LARGE"
    );
  }

  if (source.trim().length === 0) {
    return empty("Policy file is empty", "EMPTY_POLICY");
  }

  let document: ReturnType<typeof parseDocument>;
  try {
    document = parseDocument(source, {
      schema: "core",
      strict: true,
      uniqueKeys: true,
      merge: false
    });
  } catch (error) {
    return empty(
      error instanceof Error ? error.message : "YAML could not be parsed",
      "INVALID_YAML"
    );
  }

  if (document.errors.length > 0) {
    return {
      valid: false,
      config: null,
      errors: document.errors.map((error) => ({
        path: "policy",
        message: error.message.split("\n")[0] ?? "Invalid YAML",
        code: "INVALID_YAML"
      }))
    };
  }

  if (document.warnings.length > 0) {
    return {
      valid: false,
      config: null,
      errors: document.warnings.map((warning) => ({
        path: "policy",
        message: warning.message.split("\n")[0] ?? "Unsupported YAML construct",
        code: "UNSAFE_YAML"
      }))
    };
  }

  let raw: unknown;
  try {
    raw = document.toJS({ maxAliasCount: 0 });
  } catch (error) {
    return empty(
      error instanceof Error ? error.message : "YAML could not be read",
      "UNSAFE_YAML"
    );
  }

  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return empty("Policy must be a YAML mapping", "INVALID_SHAPE");
  }

  if (depthOf(raw) > POLICY_MAX_DEPTH) {
    return empty(
      `Policy nesting exceeds the ${POLICY_MAX_DEPTH}-level limit`,
      "EXCESSIVE_DEPTH"
    );
  }

  const parsed = policyConfigSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      config: null,
      errors: parsed.error.issues.map((issue) => ({
        path: issue.path.join(".") || "policy",
        message: issue.message,
        code: "VALIDATION_ERROR"
      }))
    };
  }

  return { valid: true, config: parsed.data, errors: [] };
};
