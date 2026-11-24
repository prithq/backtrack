export type ApiErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "PAYLOAD_TOO_LARGE"
  | "CONFLICT"
  | "GITHUB_UNAVAILABLE"
  | "GITHUB_ERROR"
  | "GITHUB_PERMISSION_MISSING"
  | "STALE_STATE"
  | "RATE_LIMITED"
  | "IDEMPOTENCY_CONFLICT"
  | "ACTION_NOT_UNDOABLE"
  | "TARGET_UNAVAILABLE"
  | "INTERNAL_ERROR";

/**
 * An error with an explicit HTTP status and stable machine-readable code.
 * The central error middleware serializes this shape and never leaks internals.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}
