import { z } from "zod";

import { idSchema } from "@backtrack/shared";

import { POLICY_MAX_BYTES } from "./schema.js";

export const policyRepositoryParamsSchema = z.object({
  organizationId: idSchema,
  repositoryId: idSchema
});

export const policyValidateSchema = z.object({
  source: z.string().max(POLICY_MAX_BYTES)
});

export const policyEvaluateQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(25)
});

export const policyEvaluationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(1_000).default(0),
  runId: idSchema.optional()
});

export const policyIdempotencyKeySchema = z
  .string()
  .min(8, "Idempotency-Key must be at least 8 characters")
  .max(128, "Idempotency-Key is too long")
  .regex(
    /^[A-Za-z0-9._:-]+$/,
    "Idempotency-Key may contain letters, numbers, dot, underscore, colon, and hyphen"
  );

export type PolicyValidateInput = z.infer<typeof policyValidateSchema>;
export type PolicyEvaluateQuery = z.infer<typeof policyEvaluateQuerySchema>;
export type PolicyEvaluationsQuery = z.infer<typeof policyEvaluationsQuerySchema>;
