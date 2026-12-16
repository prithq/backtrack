import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { Request } from "express";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  loadModules,
  verifiedInstallation,
  uniqueEmail,
  uniqueId,
  type TestModules
} from "./helpers.ts";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

/**
 * These tests exercise the persistence/reconciliation rules of repository sync
 * without contacting GitHub. The real GitHub path is covered by the adapter
 * module; here we drive the same database logic through `reconcileRepositories`,
 * which is exported for exactly this purpose.
 */
describeIntegration("repository synchronization", () => {
  let modules: TestModules;
  let userId: string;
  let otherUserId: string;
  let organizationId: string;
  let otherOrganizationId: string;
  let installationId: string;
  let otherInstallationId: string;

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
        { id: userId, name: "Sync Owner", email: uniqueEmail() },
        { id: otherUserId, name: "Other Owner", email: uniqueEmail() }
      ]
    });

    await prisma.organization.createMany({
      data: [
        { id: organizationId, name: "Sync Org", slug: uniqueId("sync"), createdAt: new Date() },
        {
          id: otherOrganizationId,
          name: "Other Org",
          slug: uniqueId("other"),
          createdAt: new Date()
        }
      ]
    });

    await prisma.member.createMany({
      data: [
        {
          id: uniqueId("member"),
          organizationId,
          userId,
          role: "owner",
          createdAt: new Date()
        },
        {
          id: uniqueId("member"),
          organizationId: otherOrganizationId,
          userId: otherUserId,
          role: "owner",
          createdAt: new Date()
        }
      ]
    });

    installationId = uniqueId("inst");
    otherInstallationId = uniqueId("inst");

    await prisma.gitHubInstallation.createMany({
      data: [
        {
          id: installationId,
          githubInstallationId: BigInt(Date.now() * 1000 + 1),
          organizationId,
          accountLogin: "acme",
          accountType: "ORGANIZATION",
          ...verifiedInstallation(userId)
        },
        {
          id: otherInstallationId,
          githubInstallationId: BigInt(Date.now() * 1000 + 2),
          organizationId: otherOrganizationId,
          accountLogin: "other",
          accountType: "ORGANIZATION",
          ...verifiedInstallation(otherUserId)
        }
      ]
    });
  });

  after(async () => {
    await modules.prisma.organization.deleteMany({
      where: { id: { in: [organizationId, otherOrganizationId] } }
    });
    await modules.prisma.user.deleteMany({
      where: { id: { in: [userId, otherUserId] } }
    });
  });

  const reconcile = async (
    orgId: string,
    instId: string,
    repos: {
      githubRepositoryId: bigint;
      name: string;
      fullName: string;
      ownerLogin: string;
      defaultBranch: string;
      isPrivate: boolean;
      isArchived: boolean;
      htmlUrl: string;
    }[]
  ) => {
    const { reconcileRepositories } = await import("../src/github/repositories.ts");
    return reconcileRepositories(modules.prisma, {
      organizationId: orgId,
      installationId: instId,
      repositories: repos,
      syncedAt: new Date()
    });
  };

  const makeRepo = (id: number, name: string) => ({
    githubRepositoryId: BigInt(id),
    name,
    fullName: `acme/${name}`,
    ownerLogin: "acme",
    defaultBranch: "main",
    isPrivate: false,
    isArchived: false,
    htmlUrl: `https://github.com/acme/${name}`
  });

  it("inserts new repositories as inactive by default", async () => {
    const base = 700_000 + Math.floor(Math.random() * 100_000);
    const result = await reconcile(organizationId, installationId, [
      makeRepo(base, "alpha"),
      makeRepo(base + 1, "beta")
    ]);

    assert.equal(result.added, 2);
    assert.equal(result.updated, 0);

    const rows = await modules.prisma.repository.findMany({
      where: { organizationId, githubRepositoryId: { in: [BigInt(base), BigInt(base + 1)] } }
    });

    assert.equal(rows.length, 2);
    for (const row of rows) {
      assert.equal(row.isActive, false, "repositories must not auto-activate");
      assert.equal(row.organizationId, organizationId);
    }
  });

  it("does not create duplicate rows on re-sync", async () => {
    const base = 800_000 + Math.floor(Math.random() * 100_000);
    const repos = [makeRepo(base, "gamma"), makeRepo(base + 1, "delta")];

    const first = await reconcile(organizationId, installationId, repos);
    assert.equal(first.added, 2);

    const second = await reconcile(organizationId, installationId, repos);
    assert.equal(second.added, 0);
    assert.equal(second.updated, 2);

    const count = await modules.prisma.repository.count({
      where: {
        organizationId,
        githubRepositoryId: { in: [BigInt(base), BigInt(base + 1)] }
      }
    });

    assert.equal(count, 2);
  });

  it("deactivates repositories that disappear upstream without deleting them", async () => {
    // Isolated installation so earlier tests in this suite cannot contribute
    // rows to the deactivation count.
    const isolatedId = uniqueId("inst");
    const isolatedGithubId = BigInt(Date.now() * 1000 + 77);

    await modules.prisma.gitHubInstallation.create({
      data: {
        id: isolatedId,
        githubInstallationId: isolatedGithubId,
        organizationId,
        accountLogin: "acme",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(userId)
      }
    });

    const base = 900_000 + Math.floor(Math.random() * 90_000);
    await reconcile(organizationId, isolatedId, [
      makeRepo(base, "ephemeral"),
      makeRepo(base + 1, "stable")
    ]);

    await modules.prisma.repository.updateMany({
      where: { organizationId, githubRepositoryId: BigInt(base) },
      data: { isActive: true }
    });

    // Second sync omits the first repository.
    const result = await reconcile(organizationId, isolatedId, [
      makeRepo(base + 1, "stable")
    ]);

    assert.equal(result.deactivated, 1);

    const gone = await modules.prisma.repository.findUnique({
      where: {
        organizationId_githubRepositoryId: {
          organizationId,
          githubRepositoryId: BigInt(base)
        }
      }
    });

    assert.ok(gone, "repository row must be preserved");
    assert.equal(gone.isActive, false);

    const stable = await modules.prisma.repository.findUnique({
      where: {
        organizationId_githubRepositoryId: {
          organizationId,
          githubRepositoryId: BigInt(base + 1)
        }
      }
    });

    assert.ok(stable);
    assert.equal(stable.isActive, false);
  });

  it("keeps organizations isolated when the same GitHub id appears in both", async () => {
    const sharedId = BigInt(950_000 + Math.floor(Math.random() * 40_000));

    await reconcile(organizationId, installationId, [makeRepo(Number(sharedId), "shared")]);
    await reconcile(otherOrganizationId, otherInstallationId, [
      makeRepo(Number(sharedId), "shared")
    ]);

    const rows = await modules.prisma.repository.findMany({
      where: { githubRepositoryId: sharedId }
    });

    assert.equal(rows.length, 2);
    assert.deepEqual(
      new Set(rows.map((row) => row.organizationId)),
      new Set([organizationId, otherOrganizationId])
    );
  });

  it("preserves existing data when a transaction fails partway", async () => {
    const base = 990_000 + Math.floor(Math.random() * 9_000);
    await reconcile(organizationId, installationId, [makeRepo(base, "before-failure")]);

    const before = await modules.prisma.repository.findUnique({
      where: {
        organizationId_githubRepositoryId: {
          organizationId,
          githubRepositoryId: BigInt(base)
        }
      }
    });

    assert.ok(before);

    // Simulate a mid-transaction failure by attempting a reconcile with an
    // input that violates the tenant foreign key; the transaction must roll
    // back entirely and leave the earlier row untouched.
    await assert.rejects(() =>
      reconcile("org_that_does_not_exist", installationId, [makeRepo(base + 1, "boom")])
    );

    const after = await modules.prisma.repository.findUnique({
      where: {
        organizationId_githubRepositoryId: {
          organizationId,
          githubRepositoryId: BigInt(base)
        }
      }
    });

    assert.deepEqual(after, before);
  });

  it("scopes repository reads by organization", async () => {
    const base = 880_000 + Math.floor(Math.random() * 50_000);
    await reconcile(organizationId, installationId, [makeRepo(base, "scoped")]);

    const otherOrgRows = await modules.prisma.repository.findMany({
      where: {
        organizationId: otherOrganizationId,
        githubRepositoryId: BigInt(base)
      }
    });

    assert.equal(otherOrgRows.length, 0);

    const request = {
      authContext: {
        user: { id: otherUserId, email: "x@y.z", name: "Other" },
        sessionId: "test-session",
        activeOrganizationId: otherOrganizationId
      }
    } as unknown as Request;

    const { getRepository } = await import("../src/github/repositories.ts");

    await assert.rejects(
      () => getRepository(request, organizationId, "irrelevant"),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, "FORBIDDEN");
        return true;
      }
    );
  });
});
