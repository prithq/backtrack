import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";

import { env } from "@backtrack/config";

import { PrismaClient } from "./generated/prisma/client.js";

/**
 * Adapter selection is explicit, not inferred from the connection string.
 *
 * - `neon` (production default): the Neon serverless driver over WebSocket.
 *   Application connections use Neon's pooled endpoint.
 * - `postgres`: the node-postgres adapter, for local PostgreSQL and for
 *   integration tests that run against a plain server instead of Neon.
 *
 * Migrations never go through this module: `prisma.config.ts` keeps using the
 * direct `DIRECT_URL`, so the Prisma 7 migration workflow is unchanged.
 */
const createAdapter = (): PrismaNeon | PrismaPg => {
  if (env.DATABASE_ADAPTER === "postgres") {
    return new PrismaPg({ connectionString: env.DATABASE_URL });
  }

  return new PrismaNeon({
    connectionString: env.DATABASE_URL
  });
};

/**
 * Creates an independent client (and connection pool). Integration tests use
 * this to model separate worker processes; application code normally uses the
 * singleton below.
 */
export const createPrismaClient = (): PrismaClient =>
  new PrismaClient({ adapter: createAdapter() });

export const prisma = createPrismaClient();
