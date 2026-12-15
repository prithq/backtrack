import { z } from "zod";

import { idSchema } from "@backtrack/shared";

export const intelligenceIssueParamsSchema = z.object({
  organizationId: idSchema,
  issueId: idSchema
});

export const intelligenceInsightsQuerySchema = z.object({
  repositoryId: idSchema.optional()
});

const decisionIdempotencyKeySchema = z
  .string()
  .min(8, "Idempotency-Key must be at least 8 characters")
  .max(128, "Idempotency-Key is too long")
  .regex(
    /^[A-Za-z0-9._:-]+$/,
    "Idempotency-Key may contain letters, numbers, dot, underscore, colon, and hyphen"
  );

export const intelligenceIdempotencyKeySchema = decisionIdempotencyKeySchema;

const FINDING_VALUES = ["DISMISSED", "NOT_APPLICABLE"] as const;
const RELATIONSHIP_VALUES = [
  "CONFIRMED_DUPLICATE",
  "RELATED",
  "DISMISSED",
  "NOT_APPLICABLE"
] as const;
const STALENESS_VALUES = [
  "EXEMPT",
  "BLOCKED",
  "WAITING_FOR_MAINTAINER",
  "WAITING_FOR_CONTRIBUTOR",
  "WAITING_FOR_REVIEW",
  "AWAITING_INFORMATION",
  "UNKNOWN",
  "AUTO"
] as const;

export const evidenceDecisionBodySchema = z
  .object({
    kind: z.enum(["FINDING", "RELATIONSHIP", "STALENESS"]),
    key: z.string().trim().min(2).max(160),
    relatedIssueId: idSchema.optional(),
    value: z.enum([
      ...FINDING_VALUES,
      ...RELATIONSHIP_VALUES,
      ...STALENESS_VALUES
    ]),
    note: z.string().trim().max(500).optional(),
    evidenceSignature: z.string().trim().max(80).optional()
  })
  .superRefine((value, ctx) => {
    if (value.kind === "FINDING") {
      if (!(FINDING_VALUES as readonly string[]).includes(value.value)) {
        ctx.addIssue({
          code: "custom",
          path: ["value"],
          message: "A finding decision must be DISMISSED or NOT_APPLICABLE."
        });
      }
      if (!/^[a-z0-9_]{2,80}$/.test(value.key)) {
        ctx.addIssue({
          code: "custom",
          path: ["key"],
          message: "A finding key must be a lower-case rule code."
        });
      }
      if (value.relatedIssueId) {
        ctx.addIssue({
          code: "custom",
          path: ["relatedIssueId"],
          message: "A finding decision does not take a related conversation."
        });
      }
    }

    if (value.kind === "RELATIONSHIP") {
      if (!(RELATIONSHIP_VALUES as readonly string[]).includes(value.value)) {
        ctx.addIssue({
          code: "custom",
          path: ["value"],
          message:
            "A relationship decision must be CONFIRMED_DUPLICATE, RELATED, DISMISSED, or NOT_APPLICABLE."
        });
      }
      if (!value.relatedIssueId) {
        ctx.addIssue({
          code: "custom",
          path: ["relatedIssueId"],
          message: "A relationship decision requires relatedIssueId."
        });
      }
    }

    if (value.kind === "STALENESS") {
      if (!(STALENESS_VALUES as readonly string[]).includes(value.value)) {
        ctx.addIssue({
          code: "custom",
          path: ["value"],
          message: "Unsupported staleness classification."
        });
      }
      if (value.relatedIssueId) {
        ctx.addIssue({
          code: "custom",
          path: ["relatedIssueId"],
          message: "A staleness decision does not take a related conversation."
        });
      }
    }
  });

export type EvidenceDecisionInput = z.infer<typeof evidenceDecisionBodySchema>;
