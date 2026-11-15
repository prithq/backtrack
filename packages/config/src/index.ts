import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";
import { z } from "zod";

// The backend environment file lives at the repository root. Resolve it from
// this module so the API and the worker load exactly the same file regardless
// of their working directory.
const rootEnvPath = fileURLToPath(new URL("../../../.env", import.meta.url));

loadDotenv({ path: rootEnvPath, quiet: true });

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  PORT: z.coerce.number().int().positive().max(65535).default(4000),

  DATABASE_URL: z.url(),

  CORS_ORIGIN: z.string().min(1).default("http://localhost:3000"),

  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info")
});

export const env = envSchema.parse(process.env);
