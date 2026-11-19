/**
 * Error sanitation and rate-limit awareness for GitHub API calls.
 *
 * Octokit errors can carry request headers (including `authorization`) and
 * response bodies. Nothing from this module may be logged or persisted
 * verbatim: `sanitizeGitHubError` reduces an unknown error to a short,
 * non-sensitive description and an HTTP status.
 */

export interface SanitizedGitHubError {
  /** Stable category used for retry decisions and stored errors. */
  kind:
    | "not_found"
    | "unauthorized"
    | "forbidden"
    | "rate_limited"
    | "server_error"
    | "network"
    | "validation"
    | "unknown";
  /** HTTP status when the failure came from a response. */
  status: number | null;
  /** Short, sanitized message safe to log or store. */
  message: string;
  /** Milliseconds GitHub asked us to wait, when it said so. */
  retryAfterMs: number | null;
  /** True when the rate limit is exhausted until `resetAt`. */
  rateLimitExhausted: boolean;
  /** Unix epoch seconds for the next rate-limit window, when known. */
  resetAt: number | null;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

const readNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const readHeader = (
  headers: unknown,
  name: string
): string | null => {
  const record = asRecord(headers);
  if (!record) {
    return null;
  }

  const raw = record[name] ?? record[name.toLowerCase()];

  if (typeof raw === "string") {
    return raw;
  }

  if (typeof raw === "number") {
    return String(raw);
  }

  return null;
};

/**
 * Extracts only the facts needed for retry/backoff. Never returns headers,
 * tokens, request bodies or response payloads.
 */
export const sanitizeGitHubError = (error: unknown): SanitizedGitHubError => {
  const record = asRecord(error);

  const status = readNumber(record?.status);

  const retryAfterHeader = readHeader(record?.headers, "retry-after");
  const retryAfterMs =
    retryAfterHeader !== null && Number.isFinite(Number(retryAfterHeader))
      ? Number(retryAfterHeader) * 1_000
      : null;

  const remaining = readHeader(record?.headers, "x-ratelimit-remaining");
  const reset = readHeader(record?.headers, "x-ratelimit-reset");
  const resetAt =
    reset !== null && Number.isFinite(Number(reset)) ? Number(reset) : null;
  const rateLimitExhausted = remaining !== null && Number(remaining) === 0;

  // GitHub signals secondary limits with a 403 plus a message mentioning the
  // rate limit; it is a distinct condition from a permission failure.
  const rawMessage =
    typeof record?.message === "string" ? record.message : "";
  const secondaryLimit =
    (status === 403 || status === 429) &&
    /rate limit|secondary rate/i.test(rawMessage);

  const kind: SanitizedGitHubError["kind"] =
    status === 404
      ? "not_found"
      : status === 401
        ? "unauthorized"
        : secondaryLimit || (status === 429 && rateLimitExhausted)
          ? "rate_limited"
          : status === 403
            ? "forbidden"
            : status === 422
              ? "validation"
              : status !== null && status >= 500
                ? "server_error"
                : record?.code === "ENOTFOUND" ||
                    record?.code === "ECONNRESET" ||
                    record?.name === "HttpError" && status === null
                  ? "network"
                  : "unknown";

  return {
    kind,
    status,
    // Deliberately generic: no upstream body, no user data, no headers.
    message:
      kind === "not_found"
        ? "GitHub resource not found"
        : kind === "unauthorized"
          ? "GitHub authentication failed"
          : kind === "forbidden"
            ? "GitHub access denied"
            : kind === "rate_limited"
              ? "GitHub rate limit reached"
              : kind === "validation"
                ? "GitHub rejected the request"
                : kind === "server_error"
                  ? "GitHub server error"
                  : kind === "network"
                    ? "GitHub network error"
                    : "GitHub request failed",
    retryAfterMs,
    rateLimitExhausted,
    resetAt
  };
};

/** True when retrying later could plausibly succeed. */
export const isRetryable = (error: SanitizedGitHubError): boolean =>
  error.kind === "rate_limited" ||
  error.kind === "server_error" ||
  error.kind === "network";

/**
 * Wait strategy. Rate-limited calls never retry earlier than GitHub's stated
 * window; everything else uses exponential backoff with jitter.
 */
export const computeRetryDelayMs = (
  error: SanitizedGitHubError,
  attempt: number,
  nowMs: number = Date.now()
): number => {
  if (error.kind === "rate_limited") {
    const candidates: number[] = [];

    if (error.retryAfterMs !== null && error.retryAfterMs > 0) {
      candidates.push(error.retryAfterMs);
    }

    if (error.resetAt !== null) {
      candidates.push(Math.max(0, error.resetAt * 1_000 - nowMs));
    }

    if (candidates.length > 0) {
      // Add a small cushion so we do not race the reset boundary.
      return Math.max(...candidates) + 1_000;
    }

    // No guidance: wait a full minute rather than hammering GitHub.
    return 60_000;
  }

  const base = Math.min(2_000 * 2 ** (attempt - 1), 60_000);
  const jitter = Math.floor(Math.random() * 250);

  return base + jitter;
};
