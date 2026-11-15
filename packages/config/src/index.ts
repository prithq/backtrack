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

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  PORT: z.coerce.number().int().positive().max(65535).default(4000),

  DATABASE_URL: z.url(),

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
  GITHUB_APP_ID: optionalSecret,
  GITHUB_APP_SLUG: optionalSecret,
  GITHUB_PRIVATE_KEY: optionalSecret,
  GITHUB_WEBHOOK_SECRET: optionalSecret
});

export const env = envSchema.parse(process.env);
