import type { ErrorRequestHandler } from "express";

import { logger } from "@backtrack/logger";

import { ApiError } from "../errors.js";

const statusFromError = (error: unknown): number => {
  if (error instanceof ApiError) {
    return error.status;
  }

  if (typeof error === "object" && error !== null && "status" in error) {
    const { status } = error as { status?: unknown };

    if (typeof status === "number" && status >= 400 && status <= 599) {
      return status;
    }
  }

  return 500;
};

/**
 * Better Auth signals failures with its own `APIError` shape (a `body.code`).
 * Map known codes onto HTTP statuses without importing Better Auth internals
 * into the transport layer.
 */
const authErrorCode = (error: unknown): string | null => {
  if (typeof error !== "object" || error === null) {
    return null;
  }

  const body = (error as { body?: unknown }).body;

  if (typeof body !== "object" || body === null || !("code" in body)) {
    return null;
  }

  const { code } = body as { code?: unknown };

  return typeof code === "string" ? code : null;
};

const messageFor = (error: unknown, status: number, code: string): string => {
  if (error instanceof ApiError) {
    return error.message;
  }

  if (status === 401) {
    return "Authentication required";
  }

  if (status === 403) {
    return "You do not have access to this resource";
  }

  if (status === 404) {
    return "Not found";
  }

  if (status >= 500) {
    return "Internal server error";
  }

  return code === "VALIDATION_ERROR" ? "Invalid request input" : "Request failed";
};

export const errorMiddleware: ErrorRequestHandler = (
  error,
  req,
  res,
  _next
) => {
  const status = statusFromError(error);
  const apiError = error instanceof ApiError ? error : null;
  const code = apiError?.code ?? authErrorCode(error) ?? "INTERNAL_ERROR";

  // Parser errors can carry the complete body. Upstream errors may also
  // contain headers, query strings or credentials. Log only local metadata.
  const fields = {
    status,
    method: req.method,
    route: typeof req.route?.path === "string" ? req.route.path : undefined,
    code: apiError?.code ?? (status === 400 ? "VALIDATION_ERROR" : "INTERNAL_ERROR")
  };
  if (status >= 500) {
    logger.error(fields, "Unhandled request error");
  } else {
    logger.warn(fields, "Request rejected");
  }

  // Never leak stack traces, SQL, tokens, or upstream payloads.
  res.status(status).json({
    success: false,
    message: messageFor(error, status, code),
    code
  });
};
