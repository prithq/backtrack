import { z } from "zod";

import { idSchema } from "@backtrack/shared";

export const inboxListQuerySchema = z.object({
  repositoryId: idSchema.optional(),
  kind: z.enum(["issue", "pull"]).optional(),
  severity: z.enum(["now", "soon", "watch"]).optional(),
  state: z.enum(["active", "deferred", "dismissed"]).default("active"),
  assignee: z.string().trim().min(1).max(100).optional(),
  label: z.string().trim().min(1).max(100).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  view: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
  cursor: z.string().max(2_000).optional()
});

export const inboxSessionQuerySchema = z.object({
  since: z.string().datetime({ offset: true })
});

export const inboxParamsSchema = z.object({
  organizationId: idSchema,
  issueId: idSchema
});

export const inboxDeferSchema = z.object({
  until: z.enum(["later_today", "tomorrow", "next_week", "custom"]),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date")
    .optional()
});

export const inboxDismissSchema = z.object({
  reason: z.string().trim().max(300).optional()
});

export type InboxListQuery = z.infer<typeof inboxListQuerySchema>;
export type InboxDeferInput = z.infer<typeof inboxDeferSchema>;
