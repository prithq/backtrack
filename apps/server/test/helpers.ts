/**
 * Test bootstrap.
 *
 * Integration tests run against a throwaway PostgreSQL database supplied via
 * `TEST_DATABASE_URL`. Nothing here touches the application's configured
 * database: the URL is overridden *before* any application module (which reads
 * `env` at import time) is loaded, so these tests can never write to Neon.
 *
 * If `TEST_DATABASE_URL` is not set, the suite skips instead of silently
 * passing against the wrong database.
 */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL?.trim() ?? "";

export const hasTestDatabase = TEST_DATABASE_URL.length > 0;

if (hasTestDatabase) {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  // Migrations/queries through the Prisma client use the same scratch DB.
  process.env.DIRECT_URL = TEST_DATABASE_URL;
  process.env.NODE_ENV = "test";
  process.env.LOG_LEVEL = "silent";
  process.env.BETTER_AUTH_SECRET =
    process.env.BETTER_AUTH_SECRET ??
    "test-only-secret-value-at-least-32-characters";
  process.env.BETTER_AUTH_URL =
    process.env.BETTER_AUTH_URL ?? "http://localhost:4000";
  process.env.FRONTEND_URL =
    process.env.FRONTEND_URL ?? "http://localhost:3000";

  // The production driver is Neon's WebSocket client. A local PostgreSQL has
  // no WebSocket endpoint, so tests point it at a Neon wsproxy. This keeps the
  // exact production adapter and driver in the test path.
  if (process.env.TEST_NEON_WS_PROXY) {
    const { neonConfig } = await import("@neondatabase/serverless");
    // The standalone wsproxy image speaks the v1 route; the driver defaults to
    // v2. Supplying the full path keeps the driver's normal code path intact.
    const proxyHost = process.env.TEST_NEON_WS_PROXY;
    neonConfig.wsProxy = (host: string, port: number | string) =>
      `${proxyHost}/v1?address=${host}:${port}`;
    neonConfig.useSecureWebSocket = false;
    neonConfig.pipelineTLS = false;
    neonConfig.pipelineConnect = false;
  }
}


let cached: Promise<TestModules> | null = null;

export interface TestModules {
  app: import("express").Express;
  prisma: typeof import("@backtrack/database").prisma;
  auth: typeof import("../src/auth/index.ts").auth;
  hashStateToken: typeof import("../src/github/installation-state.ts").hashStateToken;
  generateStateToken: typeof import("../src/github/installation-state.ts").generateStateToken;
  parseMemberRoles: typeof import("../src/auth/workspace.ts").parseMemberRoles;
}

/**
 * Loads application modules only after the test environment is in place.
 * Static imports would hoist above `process.env` assignment and capture the
 * wrong DATABASE_URL.
 */
export const loadModules = async (): Promise<TestModules> => {
  cached ??= (async () => {
    const { app } = await import("../src/app.ts");
    const { prisma } = await import("@backtrack/database");
    const { auth } = await import("../src/auth/index.ts");
    const { hashStateToken, generateStateToken } = await import(
      "../src/github/installation-state.ts"
    );
    const { parseMemberRoles } = await import("../src/auth/workspace.ts");

    return {
      app,
      prisma,
      auth,
      hashStateToken,
      generateStateToken,
      parseMemberRoles
    };
  })();

  return cached;
};

let idCounter = 0;

/** Collision-free identifiers for parallel-safe rows. */
export const uniqueId = (prefix: string): string => {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
};

export const uniqueEmail = (): string => `${uniqueId("user")}@example.test`;

/** Slug-safe identifier: lowercase, digits, single hyphens. */
export const uniqueSlug = (prefix: string): string => {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
};
