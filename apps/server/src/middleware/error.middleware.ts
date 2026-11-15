import type { ErrorRequestHandler } from "express";

import { logger } from "@backtrack/logger";

const isHttpError = (error: unknown): error is { status: number } => {
  if (typeof error !== "object" || error === null || !("status" in error)) {
    return false;
  }

  const { status } = error as { status?: unknown };

  return (
    typeof status === "number" && status >= 400 && status <= 599
  );
};

export const errorMiddleware: ErrorRequestHandler = (
  error,
  _req,
  res,
  _next
) => {
  const status = isHttpError(error) ? error.status : 500;

  if (status >= 500) {
    logger.error({ err: error }, "Unhandled request error");
  } else {
    logger.warn({ err: error }, "Request rejected");
  }

  res.status(status).json({
    success: false,
    message: status >= 500 ? "Internal server error" : "Request failed"
  });
};
