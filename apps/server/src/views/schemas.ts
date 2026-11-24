import { z } from "zod";

import { idSchema } from "@backtrack/shared";

export const savedViewSurfaceSchema = z.enum(["issues", "pull_requests"]);
export const savedViewVisibilitySchema = z.enum(["personal", "workspace"]);
export const savedViewSortSchema = z.enum([
  "updated_desc",
  "created_desc",
  "created_asc"
]);

const repositoryIdsSchema = z
  .array(idSchema)
  .max(50)
  .optional()
  .transform((ids) => (ids ? [...new Set(ids)] : ids));

const commonFilters = {
  state: z.string().min(1).max(20).optional(),
  search: z.string().max(200).optional(),
  author: z.string().max(100).optional(),
  repositoryIds: repositoryIdsSchema,
  sort: savedViewSortSchema.optional()
};

export const issueFiltersSchema = z
  .object({
    ...commonFilters,
    state: z.enum(["open", "closed", "all"]).optional(),
    label: z.string().max(100).optional(),
    assignee: z.string().max(100).optional()
  })
  .strict();

export const pullFiltersSchema = z
  .object({
    ...commonFilters,
    state: z.enum(["open", "closed", "merged", "all"]).optional(),
    draft: z.enum(["true", "false"]).optional(),
    base: z.string().max(200).optional()
  })
  .strict();

export const savedViewFiltersSchema = z.union([
  issueFiltersSchema,
  pullFiltersSchema
]);

const baseView = {
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).optional().nullable(),
  visibility: savedViewVisibilitySchema.default("personal"),
  repositoryId: idSchema.optional().nullable(),
  filters: savedViewFiltersSchema,
  makeDefault: z.boolean().optional()
};

export const createSavedViewSchema = z.discriminatedUnion("surface", [
  z.object({ surface: z.literal("issues"), ...baseView }),
  z.object({ surface: z.literal("pull_requests"), ...baseView })
]);

const updateBase = {
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  visibility: savedViewVisibilitySchema.optional(),
  repositoryId: idSchema.optional().nullable(),
  filters: savedViewFiltersSchema.optional(),
  makeDefault: z.boolean().optional()
};

export const updateSavedViewSchema = z.discriminatedUnion("surface", [
  z.object({ surface: z.literal("issues"), ...updateBase }),
  z.object({ surface: z.literal("pull_requests"), ...updateBase })
]);

export const savedViewListQuerySchema = z.object({
  surface: savedViewSurfaceSchema,
  repositoryId: idSchema.optional()
});

export const savedViewParamsSchema = z.object({
  organizationId: idSchema,
  viewId: idSchema
});

export const savedViewDefaultParamsSchema = z.object({
  organizationId: idSchema,
  viewId: idSchema
});

export type CreateSavedViewInput = z.infer<typeof createSavedViewSchema>;
export type UpdateSavedViewInput = z.infer<typeof updateSavedViewSchema>;
export type SavedViewFilters = z.infer<typeof savedViewFiltersSchema>;
