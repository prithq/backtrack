import { z } from "zod";

/**
 * RFC 4122 v4-compatible identifier check. Better Auth generates string IDs
 * (not necessarily UUIDs), so API identifiers are validated as opaque,
 * non-empty strings with a conservative length bound instead of UUIDs.
 */
export const idSchema = z
  .string()
  .min(1, "Identifier is required")
  .max(128, "Identifier is too long");

export const slugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must be lowercase alphanumeric words separated by hyphens"
  );

export const apiSuccessSchema = z.object({
  success: z.literal(true),
  data: z.unknown()
});

export const apiErrorSchema = z.object({
  success: z.literal(false),
  message: z.string(),
  code: z.string()
});
