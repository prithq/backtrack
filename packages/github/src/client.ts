import { Octokit } from "@octokit/rest";

import { env } from "@backtrack/config";
import { logger } from "@backtrack/logger";

import {
  computeRetryDelayMs,
  isRetryable,
  sanitizeGitHubError
} from "./errors.js";

export type InstallationOctokit = Octokit;

/**
 * Installation-scoped Octokit factory.
 *
 * Tokens are minted from the App JWT on demand and never persisted. This is the
 * only place a GitHub client is created; no personal access tokens are used.
 */
export interface GitHubClientDeps {
  /**
   * Resolves an installation-scoped Octokit. Injected so tests can supply a
   * fake client and so the API and worker can share the existing Part 2 App.
   */
  getInstallationOctokit: (installationId: number) => Promise<Octokit | null>;
}

export interface RateLimitState {
  remaining: number | null;
  resetAt: number | null;
}

/**
 * Header-aware rate limit tracker shared by every call in one worker run.
 *
 * Conservative by design: when GitHub says the budget is exhausted we wait
 * until the reset window rather than optimistically issuing more calls.
 */
export class RateLimiter {
  private remaining: number | null = null;

  private resetAt: number | null = null;

  private readonly minRemaining: number;

  constructor(minRemaining = 50) {
    this.minRemaining = minRemaining;
  }

  read(response: { headers?: Record<string, unknown> } | null): void {
    const headers = response?.headers;
    if (!headers) {
      return;
    }

    const remaining = headers["x-ratelimit-remaining"];
    const reset = headers["x-ratelimit-reset"];

    if (typeof remaining === "string" && Number.isFinite(Number(remaining))) {
      this.remaining = Number(remaining);
    }

    if (typeof reset === "string" && Number.isFinite(Number(reset))) {
      this.resetAt = Number(reset);
    }
  }

  /** Resolves after any required wait, so callers never need to sleep. */
  async throttle(): Promise<void> {
    if (this.remaining === null || this.remaining > this.minRemaining) {
      return;
    }

    if (this.resetAt === null) {
      return;
    }

    const waitMs = this.resetAt * 1_000 - Date.now() + 1_000;

    if (waitMs > 0) {
      logger.warn(
        { waitMs, remaining: this.remaining },
        "GitHub rate limit budget low; waiting for reset"
      );
      await sleep(waitMs);
      this.remaining = null;
    }
  }

  snapshot(): RateLimitState {
    return { remaining: this.remaining, resetAt: this.resetAt };
  }
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });

export interface GitHubRequestOptions {
  /** Maximum attempts including the first. */
  attempts?: number;
  /** Called before a retry sleep, e.g. to update progress or log. */
  onRetry?: (info: {
    attempt: number;
    delayMs: number;
    status: number | null;
    kind: string;
  }) => void;
}

/**
 * Executes a GitHub request with:
 *  - rate-limit awareness (no rapid retries),
 *  - exponential backoff with jitter for transient failures,
 *  - no retry for 404/401/403/422 (retrying cannot help),
 *  - sanitized errors only.
 */
export const withGitHubRetry = async <T>(
  operation: (client: Octokit) => Promise<T>,
  client: Octokit,
  limiter: RateLimiter,
  options: GitHubRequestOptions = {}
): Promise<T> => {
  const attempts = options.attempts ?? 5;
  let lastError: ReturnType<typeof sanitizeGitHubError> | null = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await limiter.throttle();

    try {
      const result = await operation(client);
      return result;
    } catch (error) {
      const sanitized = sanitizeGitHubError(error);
      lastError = sanitized;

      // Pull fresh headers off the failed response before deciding.
      const response = (error as { response?: { headers?: Record<string, unknown> } })
        .response;
      limiter.read(response ?? null);

      if (!isRetryable(sanitized) || attempt === attempts) {
        throw new GitHubRequestFailure(sanitized);
      }

      const delayMs = computeRetryDelayMs(sanitized, attempt);
      options.onRetry?.({
        attempt,
        delayMs,
        status: sanitized.status,
        kind: sanitized.kind
      });

      await sleep(delayMs);
    }
  }

  // Unreachable: the loop either returns or throws.
  throw new GitHubRequestFailure(
    lastError ?? {
      kind: "unknown",
      status: null,
      message: "GitHub request failed",
      retryAfterMs: null,
      rateLimitExhausted: false,
      resetAt: null
    }
  );
};

/**
 * Error type carrying only the sanitized facts. Callers store
 * `error.message`, which is safe for logs and for `SyncRun.error`.
 */
export class GitHubRequestFailure extends Error {
  readonly kind: string;
  readonly status: number | null;

  constructor(sanitized: ReturnType<typeof sanitizeGitHubError>) {
    super(sanitized.message);
    this.name = "GitHubRequestFailure";
    this.kind = sanitized.kind;
    this.status = sanitized.status;
  }
}

export const isNotFoundFailure = (error: unknown): boolean =>
  error instanceof GitHubRequestFailure && error.kind === "not_found";

/**
 * Bounded concurrency mapper. Deliberately does not use unrestricted
 * `Promise.all` over paginated GitHub resources.
 */
export const mapWithConcurrency = async <TInput, TOutput>(
  items: readonly TInput[],
  limit: number,
  mapper: (item: TInput, index: number) => Promise<TOutput>
): Promise<TOutput[]> => {
  if (items.length === 0) {
    return [];
  }

  const concurrency = Math.max(1, Math.min(limit, items.length));
  const results = new Array<TOutput>(items.length);
  let cursor = 0;

  const run = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;

      if (index >= items.length) {
        return;
      }

      results[index] = await mapper(items[index], index);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, run));

  return results;
};

/** Effective concurrency for GitHub calls. */
export const githubConcurrency = (): number => env.GITHUB_MAX_CONCURRENCY;

/**
 * Creates an installation client, returning null when the installation is gone
 * (404) instead of throwing. Matches the Part 2 helper's contract.
 */
export const getClient = async (
  deps: GitHubClientDeps,
  installationId: number
): Promise<InstallationOctokit | null> => {
  try {
    return await deps.getInstallationOctokit(installationId);
  } catch (error) {
    const sanitized = sanitizeGitHubError(error);

    if (sanitized.kind === "not_found") {
      return null;
    }

    throw new GitHubRequestFailure(sanitized);
  }
};
