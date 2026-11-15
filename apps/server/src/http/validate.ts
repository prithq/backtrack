import type { Request } from "express";
import type { ZodType } from "zod";

import { ApiError } from "../errors.js";

/**
 * Parses untrusted input with Zod and converts failures into a 400 ApiError
 * carrying a concise, non-sensitive field summary.
 */
export const parseInput = <T>(
  schema: ZodType<T>,
  input: unknown
): T => {
  const result = schema.safeParse(input);

  if (!result.success) {
    const summary = result.error.issues
      .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
      .join("; ");

    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      summary.length > 0 ? summary : "Invalid request input"
    );
  }

  return result.data;
};

export const getRouteParam = (request: Request, name: string): string => {
  const value = request.params[name];

  if (typeof value !== "string" || value.length === 0) {
    throw new ApiError(400, "VALIDATION_ERROR", `Missing route parameter: ${name}`);
  }

  return value;
};
