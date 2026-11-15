import { PrismaNeon } from "@prisma/adapter-neon";

import { env } from "@backtrack/config";

import { PrismaClient } from "./generated/prisma/client.js";

// Application connections must go through Neon's pooled endpoint.
const adapter = new PrismaNeon({
  connectionString: env.DATABASE_URL
});

export const prisma = new PrismaClient({
  adapter
});
