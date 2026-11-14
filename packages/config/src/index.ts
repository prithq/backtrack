
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  PORT: z.coerce.number().int().positive().default(4000),

  DATABASE_URL: z.string().url().optional(),

  CORS_ORIGIN: z.string().url().default(
    "http://localhost:5173"
  )
});

export const env = envSchema.parse(process.env);
