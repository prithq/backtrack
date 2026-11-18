import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import {
  assertIntegrationPrerequisites,
  hasTestDatabase,
  integrationGate,
  loadModules,
  uniqueEmail,
  uniqueId,
  type TestModules
} from "./helpers.ts";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

describeIntegration("github installation state", () => {
  let modules: TestModules;
  let userId: string;
  let organizationId: string;

  before(async () => {
    // Fails loudly when REQUIRE_INTEGRATION=1 but no scratch database is set.
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    const { prisma } = modules;

    userId = uniqueId("user");
    organizationId = uniqueId("org");

    await prisma.user.create({
      data: { id: userId, name: "State User", email: uniqueEmail() }
    });
    await prisma.organization.create({
      data: {
        id: organizationId,
        name: "State Org",
        slug: uniqueId("state-org"),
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
  });

  after(async () => {
    await modules.prisma.organization.deleteMany({ where: { id: organizationId } });
    await modules.prisma.user.deleteMany({ where: { id: userId } });
  });

  const createState = async (expiresInMs: number): Promise<string> => {
    const { prisma } = modules;
    const { generateStateToken, hashStateToken } = await import(
      "../src/github/installation-state.ts"
    );

    const token = generateStateToken();
    await prisma.gitHubInstallationState.create({
      data: {
        tokenHash: hashStateToken(token),
        organizationId,
        userId,
        expiresAt: new Date(Date.now() + expiresInMs)
      }
    });

    return token;
  };

  it("never stores the raw token", async () => {
    const token = await createState(60_000);
    const { prisma } = modules;
    const { hashStateToken } = await import("../src/github/installation-state.ts");

    const row = await prisma.gitHubInstallationState.findUnique({
      where: { tokenHash: hashStateToken(token) }
    });

    assert.ok(row);
    assert.notEqual(row.tokenHash, token);
    assert.match(row.tokenHash, /^[a-f0-9]{64}$/);
  });

  it("consumes a state token exactly once", async () => {
    const token = await createState(60_000);
    const { prisma } = modules;
    const { consumeStateToken, hashStateToken } = await import(
      "../src/github/installation-state.ts"
    );

    const hash = hashStateToken(token);
    const now = new Date();

    const first = await prisma.$transaction((tx) => consumeStateToken(tx, hash, now));
    assert.equal(first.ok, true);

    const second = await prisma.$transaction((tx) => consumeStateToken(tx, hash, now));
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.reason, "already_used");
    }
  });

  it("rejects an expired state token", async () => {
    const token = await createState(-1_000);
    const { prisma } = modules;
    const { consumeStateToken, hashStateToken } = await import(
      "../src/github/installation-state.ts"
    );

    const result = await prisma.$transaction((tx) =>
      consumeStateToken(tx, hashStateToken(token), new Date())
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, "expired");
    }
  });

  it("rejects an unknown state token", async () => {
    const { prisma } = modules;
    const { consumeStateToken, hashStateToken } = await import(
      "../src/github/installation-state.ts"
    );

    const result = await prisma.$transaction((tx) =>
      consumeStateToken(tx, hashStateToken("not-a-real-state"), new Date())
    );

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, "not_found");
    }
  });

  it("generates high-entropy, unique tokens", async () => {
    const { generateStateToken } = await import(
      "../src/github/installation-state.ts"
    );

    const tokens = new Set(
      Array.from({ length: 32 }, () => generateStateToken())
    );

    assert.equal(tokens.size, 32);
    for (const token of tokens) {
      // 32 random bytes base64url-encoded.
      assert.ok(token.length >= 42);
    }
  });

  it("cannot reassign an installation to a different organization", async () => {
    const { prisma } = modules;
    const otherOrgId = uniqueId("org");
    const otherUserId = uniqueId("user");

    await prisma.user.create({
      data: { id: otherUserId, name: "Other", email: uniqueEmail() }
    });
    await prisma.organization.create({
      data: {
        id: otherOrgId,
        name: "Other Org",
        slug: uniqueId("other"),
        createdAt: new Date()
      }
    });

    const githubInstallationId = BigInt(Date.now() * 1000 + 901);

    await prisma.gitHubInstallation.create({
      data: {
        id: uniqueId("inst"),
        githubInstallationId,
        organizationId,
        accountLogin: "acme",
        accountType: "ORGANIZATION",
        connectedByUserId: userId
      }
    });

    // A second organisation claiming the same GitHub installation id must be
    // rejected by the database's unique constraint.
    await assert.rejects(() =>
      prisma.gitHubInstallation.create({
        data: {
          id: uniqueId("inst"),
          githubInstallationId,
          organizationId: otherOrgId,
          accountLogin: "acme",
          accountType: "ORGANIZATION",
          connectedByUserId: otherUserId
        }
      })
    );

    const owners = await prisma.gitHubInstallation.findMany({
      where: { githubInstallationId }
    });

    assert.equal(owners.length, 1);
    assert.equal(owners[0].organizationId, organizationId);

    await prisma.organization.delete({ where: { id: otherOrgId } });
    await prisma.user.delete({ where: { id: otherUserId } });
  });
});
