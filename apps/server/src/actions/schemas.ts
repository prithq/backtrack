import { z } from "zod";

import { idSchema } from "@backtrack/shared";

const numberSchema = z.coerce.number().int().positive().max(1_000_000_000);
const expectedUpdatedAt = z.string().datetime({ offset: true }).optional();
const expectedState = z.enum(["open", "closed", "merged"]).optional();
const idempotencyKeySchema = z
  .string()
  .min(8, "Idempotency-Key must be at least 8 characters")
  .max(128, "Idempotency-Key is too long")
  .regex(
    /^[A-Za-z0-9._:-]+$/,
    "Idempotency-Key may contain letters, numbers, dot, underscore, colon, and hyphen"
  );

const stateChangeBase = {
  number: numberSchema,
  expectedState,
  expectedUpdatedAt
};

export const actionRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("issue.close"),
    targetType: z.literal("issue"),
    ...stateChangeBase
  }),
  z.object({
    action: z.literal("issue.reopen"),
    targetType: z.literal("issue"),
    ...stateChangeBase
  }),
  z.object({
    action: z.literal("pull.close"),
    targetType: z.literal("pull_request"),
    ...stateChangeBase
  }),
  z.object({
    action: z.literal("pull.reopen"),
    targetType: z.literal("pull_request"),
    ...stateChangeBase
  }),
  z.object({
    action: z.literal("issue.assign"),
    targetType: z.literal("issue"),
    number: numberSchema,
    login: z
      .string()
      .min(1)
      .max(39)
      .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/, "Invalid GitHub login"),
    expectedUpdatedAt
  }),
  z.object({
    action: z.literal("issue.unassign"),
    targetType: z.literal("issue"),
    number: numberSchema,
    login: z
      .string()
      .min(1)
      .max(39)
      .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/, "Invalid GitHub login"),
    expectedUpdatedAt
  }),
  z.object({
    action: z.literal("issue.add_label"),
    targetType: z.literal("issue"),
    number: numberSchema,
    label: z.string().min(1).max(100),
    expectedUpdatedAt
  }),
  z.object({
    action: z.literal("issue.remove_label"),
    targetType: z.literal("issue"),
    number: numberSchema,
    label: z.string().min(1).max(100),
    expectedUpdatedAt
  })
]);

export type ActionRequestInput = z.infer<typeof actionRequestSchema>;

export const idempotencyKeyFrom = (value: unknown): string => {
  const result = idempotencyKeySchema.safeParse(value);
  if (!result.success) {
    throw new Error(result.error.issues[0]?.message ?? "Invalid Idempotency-Key");
  }
  return result.data;
};

export const idempotencyKeySchemaExport = idempotencyKeySchema;

export const actionQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
  number: numberSchema.optional()
});

export const repositoryActionParamsSchema = z.object({
  organizationId: idSchema,
  repositoryId: idSchema
});

export const actionParamsSchema = repositoryActionParamsSchema.extend({
  actionId: idSchema
});
