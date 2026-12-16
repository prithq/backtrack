/**
 * Test bootstrap.
 *
 * Integration tests run against a throwaway PostgreSQL database supplied via
 * `TEST_DATABASE_URL`. Nothing here touches the application's configured
 * database: the URL is overridden *before* any application module (which reads
 * `env` at import time) is loaded, so these tests can never write to Neon.
 *
 * Gating (Part 3):
 *  - by default, a missing `TEST_DATABASE_URL` skips integration suites so a
 *    contributor can still run unit tests;
 *  - with `REQUIRE_INTEGRATION=1` (used by `pnpm test:integration`), a missing
 *    database, or Redis where required, fails loudly instead of skipping. This
 *    is what stops "0 tests, 0 failures" from looking like a pass.
 */

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL?.trim() ?? "";

export const hasTestDatabase = TEST_DATABASE_URL.length > 0;

/** Explicit integration mode: missing infrastructure is a failure. */
export const REQUIRE_INTEGRATION =
  process.env.REQUIRE_INTEGRATION === "1" ||
  process.env.REQUIRE_INTEGRATION === "true";

export const TEST_REDIS_URL =
  process.env.TEST_REDIS_URL?.trim() ??
  process.env.REDIS_URL?.trim() ??
  "redis://127.0.0.1:6379";

/**
 * Throws when integration mode is requested but its prerequisites are absent.
 * Called from each suite's `before` hook so the failure is attributed to that
 * suite rather than to an import.
 *
 * `requireRedis` performs a real ping, not just a URL check: a configured but
 * unreachable Redis must fail the run instead of letting every Redis-backed
 * case skip and report zero failures.
 */
export const assertIntegrationPrerequisites = async (options?: {
  requireRedis?: boolean;
}): Promise<void> => {
  if (!REQUIRE_INTEGRATION) {
    return;
  }

  if (!hasTestDatabase) {
    throw new Error(
      "REQUIRE_INTEGRATION is set but TEST_DATABASE_URL is empty. Point it at a disposable PostgreSQL database."
    );
  }

  if (options?.requireRedis) {
    if (!TEST_REDIS_URL) {
      throw new Error(
        "REQUIRE_INTEGRATION is set but no Redis URL is configured (TEST_REDIS_URL)."
      );
    }

    const { checkRedisReadiness } = await import("@backtrack/queue");
    const readiness = await checkRedisReadiness(2_000);

    if (!readiness.ok) {
      throw new Error(
        `REQUIRE_INTEGRATION is set but Redis is not reachable at TEST_REDIS_URL: ${
          readiness.error ?? "unknown error"
        }`
      );
    }
  }
};

/**
 * Gate for integration suites.
 *
 * - normal runs: skipped when no test database is configured, so unit tests
 *   still run on a machine without PostgreSQL;
 * - `REQUIRE_INTEGRATION=1`: the suite is NOT skipped, so its `before` hook
 *   throws and the run fails loudly. This is what prevents an entire suite from
 *   silently reporting zero tests as a success.
 *
 * This is a function rather than a constant because `node:test` globals are not
 * defined in the module scope that imports this helper; the caller must pass its
 * own `describe`/`describe.skip`.
 */
export const integrationGate = (options: {
  describe: typeof describe;
  describeSkip: typeof describe.skip;
}): typeof describe =>
  REQUIRE_INTEGRATION ? options.describe : hasTestDatabase ? options.describe : options.describeSkip;

if (hasTestDatabase) {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  // Migrations/queries through the Prisma client use the same scratch DB.
  process.env.DIRECT_URL = TEST_DATABASE_URL;
  // Queue producers read REDIS_URL at import time. Point them at the same Redis
  // the test readiness checks use, never at a developer's or shared instance.
  process.env.REDIS_URL = TEST_REDIS_URL;
  process.env.NODE_ENV = "test";
  process.env.LOG_LEVEL = "silent";
  process.env.BETTER_AUTH_SECRET =
    process.env.BETTER_AUTH_SECRET ??
    "test-only-secret-value-at-least-32-characters";
  process.env.BETTER_AUTH_URL =
    process.env.BETTER_AUTH_URL ?? "http://localhost:4000";
  process.env.FRONTEND_URL =
    process.env.FRONTEND_URL ?? "http://localhost:3000";

  // Part 3 tests use a plain PostgreSQL connection by default. The Neon driver
  // remains the production path and can still be exercised by supplying
  // TEST_DATABASE_ADAPTER=neon together with TEST_NEON_WS_PROXY.
  if (process.env.TEST_DATABASE_ADAPTER !== "neon") {
    process.env.DATABASE_ADAPTER = "postgres";
  }

  // A fixed webhook secret keeps signature tests deterministic.
  process.env.GITHUB_WEBHOOK_SECRET =
    process.env.GITHUB_WEBHOOK_SECRET ??
    "test-webhook-secret-value-for-hmac-verification";

  if (process.env.TEST_DATABASE_ADAPTER === "neon" && process.env.TEST_NEON_WS_PROXY) {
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

/**
 * Creates an isolated workspace (organization + owner membership + installation
 * + repository) for Part 3 tests. Returns the ids needed by the callers.
 */
export interface Fixture {
  userId: string;
  organizationId: string;
  installationId: string;
  repositoryId: string;
  githubInstallationId: bigint;
  githubRepositoryId: bigint;
}

/** Synthetic proof for domain fixtures that predate installation authorization. */
export const verifiedInstallation = (userId: string) => ({
  connectedByUserId: userId,
  verifiedAt: new Date(0),
  verifiedAccountId: 1n,
  verifiedGithubUserId: 2n,
  verifiedByUserId: userId
});

export const createFixture = async (
  prisma: TestModules["prisma"],
  options: { githubIdOffset?: number; active?: boolean } = {}
): Promise<Fixture> => {
  const userId = uniqueId("user");
  const organizationId = uniqueId("org");
  const installationId = uniqueId("inst");
  const offset = options.githubIdOffset ?? Math.floor(Math.random() * 1_000_000);
  const githubInstallationId = BigInt(Date.now() * 1000 + offset);
  const githubRepositoryId = BigInt(Date.now() * 1000 + offset + 1_000_000);

  await prisma.user.create({
    data: { id: userId, name: "Fixture Owner", email: uniqueEmail() }
  });

  await prisma.organization.create({
    data: {
      id: organizationId,
      name: "Fixture Workspace",
      slug: uniqueSlug("fixture"),
      createdAt: new Date()
    }
  });

  await prisma.member.create({
    data: {
      id: uniqueId("member"),
      organizationId,
      userId,
      role: "owner",
      createdAt: new Date()
    }
  });

  await prisma.gitHubInstallation.create({
    data: {
      id: installationId,
      githubInstallationId,
      organizationId,
      accountLogin: "fixture-org",
      accountType: "ORGANIZATION",
      ...verifiedInstallation(userId)
    }
  });

  const repository = await prisma.repository.create({
    data: {
      githubRepositoryId,
      installationId,
      organizationId,
      name: "fixture-repo",
      fullName: "fixture-org/fixture-repo",
      ownerLogin: "fixture-org",
      defaultBranch: "main",
      htmlUrl: "https://github.com/fixture-org/fixture-repo",
      isActive: options.active ?? true
    },
    select: { id: true }
  });

  return {
    userId,
    organizationId,
    installationId,
    repositoryId: repository.id,
    githubInstallationId,
    githubRepositoryId
  };
};

/** Removes a fixture and everything that cascades from it. */
export const destroyFixture = async (
  prisma: TestModules["prisma"],
  fixture: Fixture
): Promise<void> => {
  await prisma.organization.deleteMany({ where: { id: fixture.organizationId } });
  await prisma.user.deleteMany({ where: { id: fixture.userId } });
};
