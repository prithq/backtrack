import assert from "node:assert/strict";
import { describe, it } from "node:test";

/**
 * Repair 2 / H8: required-integration gating.
 *
 * `REQUIRE_INTEGRATION=1` used to check only that environment variables were
 * present. A configured but unreachable Redis therefore let every Redis-backed
 * case skip, and the run reported success with zero executions. This file runs
 * in its own Node test process, so mutating the environment before importing
 * the helper cannot affect other suites.
 */
describe("integration prerequisite gating", () => {
  it("fails when required integration cannot reach Redis", async () => {
    process.env.REQUIRE_INTEGRATION = "1";
    // A syntactically valid database URL satisfies the first check; the test is
    // specifically about the Redis reachability check.
    process.env.TEST_DATABASE_URL =
      "postgresql://backtrack:backtrack@127.0.0.1:65432/backtrack_test";
    process.env.TEST_REDIS_URL = "redis://127.0.0.1:1";
    delete process.env.REDIS_URL;

    const helpers = await import("./helpers.js");

    await assert.rejects(
      () => helpers.assertIntegrationPrerequisites({ requireRedis: true }),
      /Redis is not reachable/
    );
  });
});
