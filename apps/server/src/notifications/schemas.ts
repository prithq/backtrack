import { z } from "zod";

import { idSchema, NOTIFICATION_CATEGORIES, NOTIFICATION_LIMITS } from "@backtrack/shared";

/**
 * Notification API input schemas.
 *
 * The recipient is never accepted from the client. It is always the
 * authenticated session user, and every query is additionally constrained to
 * the workspace from the path after a membership check.
 */

export const notificationParamsSchema = z.object({
  organizationId: idSchema,
  notificationId: idSchema
});

export const workspaceParamsSchema = z.object({
  organizationId: idSchema
});

export const notificationCategorySchema = z.enum(NOTIFICATION_CATEGORIES);

export const notificationListQuerySchema = z.object({
  category: notificationCategorySchema.optional(),
  state: z.enum(["all", "unread", "read"]).default("all"),
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(NOTIFICATION_LIMITS.maxPageSize)
    .default(NOTIFICATION_LIMITS.defaultPageSize)
});

export const notificationPreferenceUpdateSchema = z.object({
  category: notificationCategorySchema,
  enabled: z.boolean()
});

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
export type NotificationPreferenceUpdate = z.infer<
  typeof notificationPreferenceUpdateSchema
>;
