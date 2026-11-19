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

describeIntegration("workspace authorization", () => {
  let modules: TestModules;
  let userId: string;
  let otherUserId: string;
  let organizationId: string;
  let otherOrganizationId: string;

  before(async () => {
    // Fails loudly when REQUIRE_INTEGRATION=1 but no scratch database is set.
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    const { prisma } = modules;

    userId = uniqueId("user");
    otherUserId = uniqueId("user");
    organizationId = uniqueId("org");
    otherOrganizationId = uniqueId("org");

    await prisma.user.createMany({
      data: [
        {
          id: userId,
          name: "Owner",
          email: uniqueEmail(),
          emailVerified: true
        },
        {
          id: otherUserId,
          name: "Outsider",
          email: uniqueEmail(),
          emailVerified: true
        }
      ]
    });

    await prisma.organization.createMany({
      data: [
        { id: organizationId, name: "Workspace A", slug: uniqueId("ws-a"), createdAt: new Date() },
        {
          id: otherOrganizationId,
          name: "Workspace B",
          slug: uniqueId("ws-b"),
          createdAt: new Date()
        }
      ]
    });

    // The owner belongs only to workspace A.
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
    // Cascades remove members/installations/repositories.
    await modules.prisma.organization.deleteMany({
      where: { id: { in: [organizationId, otherOrganizationId] } }
    });
    await modules.prisma.user.deleteMany({
      where: { id: { in: [userId, otherUserId] } }
    });
  });

  it("accepts a member and reports their roles", async () => {
    const { requireMembership } = await import("../src/auth/workspace.ts");
    const membership = await requireMembership(userId, organizationId);

    assert.equal(membership.organizationId, organizationId);
    assert.deepEqual(membership.roles, ["owner"]);
  });

  it("rejects a non-member", async () => {
    const { requireMembership } = await import("../src/auth/workspace.ts");

    await assert.rejects(
      () => requireMembership(otherUserId, organizationId),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal((error as { code?: string }).code, "FORBIDDEN");
        return true;
      }
    );
  });

  it("rejects cross-organization access for an authenticated non-member", async () => {
    const { requireMembership } = await import("../src/auth/workspace.ts");

    // `userId` owns A but has no row in B.
    await assert.rejects(
      () => requireMembership(userId, otherOrganizationId),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, "FORBIDDEN");
        return true;
      }
    );
  });

  it("does not treat 'admin' as 'owner'", async () => {
    const { requireRole } = await import("../src/auth/workspace.ts");
    const adminUserId = uniqueId("user");

    await modules.prisma.user.create({
      data: {
        id: adminUserId,
        name: "Admin",
        email: uniqueEmail(),
        emailVerified: true
      }
    });

    await modules.prisma.member.create({
      data: {
        id: uniqueId("member"),
        organizationId,
        userId: adminUserId,
        role: "admin",
        createdAt: new Date()
      }
    });

    await assert.rejects(
      () => requireRole(adminUserId, organizationId, ["owner"]),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, "FORBIDDEN");
        return true;
      }
    );

    const asAdmin = await requireRole(adminUserId, organizationId, ["owner", "admin"]);
    assert.deepEqual(asAdmin.roles, ["admin"]);
  });

  it("parses multi-role strings into discrete tokens without substring matches", async () => {
    const { parseMemberRoles } = await import("../src/auth/workspace.ts");

    assert.deepEqual(parseMemberRoles("owner,admin"), ["owner", "admin"]);
    assert.deepEqual(parseMemberRoles(" admin , member "), ["admin", "member"]);
    // A value that merely contains a role name is not that role.
    assert.deepEqual(parseMemberRoles("superowner"), []);
    assert.deepEqual(parseMemberRoles(""), []);
  });
});
