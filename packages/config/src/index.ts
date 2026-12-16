import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";
import { z } from "zod";

// The backend environment file lives at the repository root. Resolve it from
// this module so the API and the worker load exactly the same file regardless
// of their working directory.
const rootEnvPath = fileURLToPath(new URL("../../../.env", import.meta.url));

loadDotenv({ path: rootEnvPath, quiet: true });

/**
 * Treats blank/whitespace-only values as "not configured". `.env` files
 * commonly contain `FOO=""` placeholders, which must not pass a `.min(1)` check.
 */
const optionalSecret = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

const limit = (fallback: number, max: number, min = 1) =>
  z.coerce.number().int().min(min).max(max).default(fallback);
const model = z.string().regex(/^[a-zA-Z0-9._-]{1,100}$/);

export const aiSchema = z.object({
  SEMANTIC_DECISIONS: z.enum(["on", "off"]).default("on"),
  AI_PROVIDER: z.enum(["disabled", "fake", "gemini", "workspace"]).default("disabled"),
  AI_GENERATION_MODEL: model.default("gemini-3.5-flash-lite"),
  AI_EMBEDDING_MODEL: model.default("gemini-embedding-2"),
  AI_GOOGLE_API_KEY: optionalSecret,
  AI_ENCRYPTION_KEY: optionalSecret,
  AI_OPENAI_API_KEY: optionalSecret,
  AI_ANTHROPIC_API_KEY: optionalSecret,
  AI_OPENROUTER_API_KEY: optionalSecret,
  AI_JEV_API_KEY: optionalSecret,
  AI_MANAGED_EMBED: optionalSecret,
  AI_MANAGED_DECIDE: optionalSecret,
  AI_MANAGED_GENERATE: optionalSecret,
  AI_EMBEDDING_REVISION: model.default("v1"),
  AI_MANAGED_REVISION: limit(1, 100000000),
  AI_TIMEOUT_MS: limit(15000, 25000, 100),
  AI_MAX_INPUT_BYTES: limit(4096, 32000),
  AI_MAX_OUTPUT_TOKENS: limit(512, 4096),
  AI_CONCURRENCY: limit(2, 8),
  AI_MAX_RETRIES: limit(1, 3, 0),
  AI_DAILY_REQUESTS: limit(20, 10000, 0),
  AI_DAILY_TOKENS: limit(50000, 100000000, 0)
}).refine(c => c.AI_PROVIDER !== "gemini" || !!c.AI_GOOGLE_API_KEY, {
  message: "Gemini requires AI_GOOGLE_API_KEY"
});

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  PORT: z.coerce.number().int().positive().max(65535).default(4000),

  DATABASE_URL: z.url(),

  /**
   * Explicit database adapter selection. Never inferred from the URL: Neon's
   * WebSocket driver and node-postgres behave differently, and a local
   * PostgreSQL has no WebSocket endpoint.
   */
  DATABASE_ADAPTER: z.enum(["neon", "postgres"]).default("neon"),

  CORS_ORIGIN: z.string().min(1).default("http://localhost:3000"),

  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),

  // Better Auth
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  FRONTEND_URL: z.url(),

  // GitHub OAuth app (user sign-in). Optional so local dev can run without it.
  GITHUB_CLIENT_ID: optionalSecret,
  GITHUB_CLIENT_SECRET: optionalSecret,

  // GitHub App (repository access). Optional: features return 503 when absent.
  GITHUB_APP_CLIENT_ID: optionalSecret,
  GITHUB_APP_CLIENT_SECRET: optionalSecret,
  GITHUB_APP_ID: optionalSecret,
  GITHUB_APP_SLUG: optionalSecret,
  GITHUB_PRIVATE_KEY: optionalSecret,
  GITHUB_WEBHOOK_SECRET: optionalSecret,

  // ---------------------------------------------------------------------------
  // Part 3: background processing
  //
  // Redis is optional in configuration so an API-only deployment can boot, but
  // the worker fails fast when it cannot reach Redis. The API never connects to
  // Redis: accepted webhooks are durable in PostgreSQL before any 2xx.
  // ---------------------------------------------------------------------------
  REDIS_URL: z
    .string()
    .min(1)
    .default("redis://localhost:6379")
    .transform((value) => value.trim()),

  /// Bounded concurrency for GitHub API calls and for queue workers.
  GITHUB_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(4),

  /// Initial history window in days for issue/PR/commit synchronization.
  GITHUB_SYNC_WINDOW_DAYS: z.coerce.number().int().min(1).max(3650).default(90),

  /// Overlap applied to incremental/reconciliation windows, in hours, so a
  /// small clock skew or late delivery cannot skip an update.
  GITHUB_SYNC_OVERLAP_HOURS: z.coerce.number().int().min(0).max(72).default(6),

  /// Maximum dispatch attempts for one outbox row. When the next attempt would
  /// reach this limit the row becomes FAILED and is no longer claimed, so a
  /// permanently broken payload cannot spin forever.
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(8),

  /// How often active repositories are considered for reconciliation.
  GITHUB_RECONCILE_INTERVAL_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(168)
    .default(6),

  /// Maximum repositories enqueued by one reconciliation sweep. The sweep
  /// rotates by `reconcileAttemptedAt`, so failed repositories cannot starve
  /// the rest.
  GITHUB_RECONCILE_BATCH_SIZE: z.coerce
    .number()
    .int()
    .min(1)
    .max(500)
    .default(25),

  /// A PENDING reconciliation whose published job disappeared, or a RUNNING
  /// reconciliation whose worker stopped updating progress for this many hours,
  /// is failed by the next sweep so it cannot block the repository forever.
  GITHUB_RECONCILE_STALE_RUN_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(720)
    .default(12),

  /// Maximum pull requests whose reviews/review comments are refreshed by one
  /// sync run. Work is resumable per PR, so a large initial sync stays bounded.
  GITHUB_REVIEW_BATCH_SIZE: z.coerce
    .number()
    .int()
    .min(1)
    .max(200)
    .default(25),

  /// Safety refresh for reviews whose PR `updated_at` did not change upstream.
  /// PRs are re-read at least this often, oldest first, in bounded batches.
  GITHUB_REVIEW_REFRESH_HOURS: z.coerce
    .number()
    .int()
    .min(1)
    .max(720)
    .default(24),

  /// Maximum webhook payload size retained for replay, in megabytes.
  WEBHOOK_BODY_LIMIT_MB: z.coerce.number().min(0.1).max(25).default(2),

  /// Days to keep stored webhook payloads before pruning (retention policy).
  WEBHOOK_PAYLOAD_RETENTION_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(365)
    .default(14),

  /// A worker that dies mid-delivery leaves the row in PROCESSING. After this
  /// many minutes the retention sweep returns it to RECEIVED and schedules a
  /// fresh dispatch, so the delivery cannot be stranded forever.
  WEBHOOK_PROCESSING_STALE_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(1_440)
    .default(30),

  /// Stale thresholds used by deterministic maintenance metrics.
  METRICS_STALE_ISSUE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  METRICS_STALE_PULL_REQUEST_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(365)
    .default(14),
  METRICS_ACTIVE_CONTRIBUTOR_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(365)
    .default(30)
});

export const env = { ...envSchema.parse(process.env), ...aiSchema.parse(process.env) };
