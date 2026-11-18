import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";

import type * as GitHubModule from "@backtrack/github";

import {
  assertIntegrationPrerequisites,
  createFixture,
  destroyFixture,
  integrationGate,
  loadModules,
  uniqueEmail,
  uniqueId,
  type Fixture,
  type TestModules
} from "./helpers.js";

/**
 * The callback path calls `requireGitHubApp()` before linking. Tests provide a
 * throwaway RSA key and never sign a request: the installation lookup is
 * injected below. The key must exist before `app.ts` is first imported.
 */
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2_048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" }
});

process.env.GITHUB_APP_ID = "123456";
process.env.GITHUB_APP_SLUG = "backtrack-test-app";
process.env.GITHUB_PRIVATE_KEY = privateKey;

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

let github: typeof GitHubModule;

const loadGithub = async (): Promise<typeof GitHubModule> => {
  github ??= await import("@backtrack/github");
  return github;
};

describeIntegration("installation callback reconnect", () => {
  let modules: TestModules;
  let fixture: Fixture;

  before(async () => {
    await assertIntegrationPrerequisites();
    github = await loadGithub();
    modules = await loadModules();
  });

  beforeEach(async () => {
    fixture = await createFixture(modules.prisma, { active: true });
  });

  after(async () => {
    await modules.prisma.$disconnect();
  });

  const issuePayload = () => ({
    action: "opened",
    issue: {
      id: Number(fixture.githubRepositoryId) + 1,
      number: 1,
      title: "Reconnect test issue",
      state: "open",
      user: { id: 990_001, login: "reconnect-user", type: "User" },
      labels: [],
      assignees: [],
      comments: 0,
      html_url: "https://github.com/fixture-org/fixture-repo/issues/1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
      closed_at: null
    },
    repository: {
      id: Number(fixture.githubRepositoryId),
      name: "fixture-repo",
      full_name: "fixture-org/fixture-repo",
      owner: { login: "fixture-org" }
    },
    installation: { id: Number(fixture.githubInstallationId) }
  });

  it("clears deletedAt, restores repositories and accepts webhooks after reconnect", async () => {
    // Simulate the GitHub App being removed, which soft-removes the installation
    // and its repositories.
    await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: {
        action: "deleted",
        installation: { id: Number(fixture.githubInstallationId) },
        repositories: []
      }
    });

    // While the tombstone is set, every repository webhook is ignored.
    await assert.rejects(
      () =>
        github.applyWebhookDelivery({
          client: modules.prisma,
          eventName: "issues",
          action: "opened",
          payload: issuePayload()
        }),
      (error: unknown) => {
        assert.equal((error as { name?: string }).name, "IgnorableDelivery");
        return true;
      }
    );

    const { generateStateToken, hashStateToken } = await import(
      "../src/github/installation-state.ts"
    );
    const { completeInstallationCallback } = await import(
      "../src/github/installations.ts"
    );

    const state = generateStateToken();
    await modules.prisma.gitHubInstallationState.create({
      data: {
        tokenHash: hashStateToken(state),
        organizationId: fixture.organizationId,
        userId: fixture.userId,
        expiresAt: new Date(Date.now() + 60_000)
      }
    });

    const connected = await completeInstallationCallback(
      {
        state,
        installationId: Number(fixture.githubInstallationId),
        setupAction: "install"
      },
      {
        fetchInstallationDetails: async () => ({
          installationId: fixture.githubInstallationId,
          accountLogin: "fixture-org",
          accountType: "ORGANIZATION"
        })
      }
    );

    assert.equal(connected.status, "ACTIVE");

    const installation = await modules.prisma.gitHubInstallation.findUnique({
      where: { id: fixture.installationId }
    });
    assert.equal(installation?.status, "ACTIVE");
    assert.equal(installation?.deletedAt, null);

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });
    assert.equal(repository?.availability, "AVAILABLE");
    assert.equal(repository?.removedAt, null);
    assert.equal(repository?.isActive, true, "prior opt-in must be restored");
    assert.equal(repository?.wasActiveBeforeRemoval, false);

    // The same delivery that was ignored before the reconnect now applies.
    const outcome = await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload: issuePayload()
    });

    assert.equal(outcome.outcome, "processed");

    await destroyFixture(modules.prisma, fixture);
  });

  it("allows reconnecting through a different member of the same workspace", async () => {
    const secondUserId = uniqueId("user");
    await modules.prisma.user.create({
      data: {
        id: secondUserId,
        name: "Second Owner",
        email: uniqueEmail()
      }
    });
    await modules.prisma.member.create({
      data: {
        id: uniqueId("member"),
        organizationId: fixture.organizationId,
        userId: secondUserId,
        role: "owner",
        createdAt: new Date()
      }
    });

    await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: {
        action: "deleted",
        installation: { id: Number(fixture.githubInstallationId) },
        repositories: []
      }
    });

    const { generateStateToken, hashStateToken } = await import(
      "../src/github/installation-state.ts"
    );
    const { completeInstallationCallback } = await import(
      "../src/github/installations.ts"
    );

    const state = generateStateToken();
    await modules.prisma.gitHubInstallationState.create({
      data: {
        tokenHash: hashStateToken(state),
        organizationId: fixture.organizationId,
        userId: secondUserId,
        expiresAt: new Date(Date.now() + 60_000)
      }
    });

    const connected = await completeInstallationCallback(
      {
        state,
        installationId: Number(fixture.githubInstallationId),
        setupAction: "install"
      },
      {
        fetchInstallationDetails: async () => ({
          installationId: fixture.githubInstallationId,
          accountLogin: "fixture-org",
          accountType: "ORGANIZATION"
        })
      }
    );

    assert.equal(connected.status, "ACTIVE");

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });
    assert.equal(repository?.isActive, true);

    await destroyFixture(modules.prisma, fixture);
    await modules.prisma.user.deleteMany({ where: { id: secondUserId } });
  });

  it("does not restore repositories the user removed from an active installation", async () => {
    // A browser reconnect is not a reinstall. If the installation itself was
    // never removed or suspended, individually removed repositories must stay
    // removed; otherwise a reconnect silently re-enables analysis on them.
    const removed = await github.applyInstallationRepositoriesEvent(
      modules.prisma,
      {
        action: "removed",
        payload: {
          action: "removed",
          installation: { id: Number(fixture.githubInstallationId) },
          repositories_added: [],
          repositories_removed: [
            {
              id: Number(fixture.githubRepositoryId),
              name: "fixture-repo",
              full_name: "fixture-org/fixture-repo",
              owner: { login: "fixture-org" }
            }
          ]
        }
      }
    );

    assert.equal(removed.outcome, "processed");

    const { generateStateToken, hashStateToken } = await import(
      "../src/github/installation-state.ts"
    );
    const { completeInstallationCallback } = await import(
      "../src/github/installations.ts"
    );

    const state = generateStateToken();
    await modules.prisma.gitHubInstallationState.create({
      data: {
        tokenHash: hashStateToken(state),
        organizationId: fixture.organizationId,
        userId: fixture.userId,
        expiresAt: new Date(Date.now() + 60_000)
      }
    });

    await completeInstallationCallback(
      {
        state,
        installationId: Number(fixture.githubInstallationId),
        setupAction: "update"
      },
      {
        fetchInstallationDetails: async () => ({
          installationId: fixture.githubInstallationId,
          accountLogin: "fixture-org",
          accountType: "ORGANIZATION"
        })
      }
    );

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });

    assert.equal(repository?.availability, "REMOVED");
    assert.equal(repository?.isActive, false);
    assert.equal(repository?.wasActiveBeforeRemoval, true);

    await destroyFixture(modules.prisma, fixture);
  });
});
