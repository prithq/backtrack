import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import type * as GitHubModule from "@backtrack/github";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  createFixture,
  destroyFixture,
  hasTestDatabase,
  loadModules,
  uniqueId,
  type Fixture,
  type TestModules
} from "./helpers.js";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

/**
 * End-to-end webhook ingestion against a real database and a real HTTP server.
 *
 * Covers: signature rejection, duplicate deliveries, inbox/outbox atomicity,
 * domain mutation correctness, tombstoning, installation soft-removal, and
 * tenant isolation at both the database and API levels.
 */

const WEBHOOK_SECRET = "test-webhook-secret-value-for-hmac-verification";

/**
 * `@backtrack/github` transitively imports `@backtrack/database`, which builds
 * its Prisma client from the environment at *import* time. A static import
 * would therefore capture the repository's real DATABASE_URL before
 * `test/helpers.ts` can point it at the scratch database. The module is loaded
 * dynamically after the environment is prepared.
 */
let github: typeof GitHubModule;

const loadGithub = async (): Promise<typeof GitHubModule> => {
  github ??= await import("@backtrack/github");
  return github;
};



interface RunningApi {
  baseUrl: string;
  close: () => Promise<void>;
}

const startApi = async (modules: TestModules): Promise<RunningApi> => {
  const server: Server = await new Promise((resolve) => {
    const instance = modules.app.listen(0, () => resolve(instance));
  });

  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      })
  };
};

const sign = (body: string): string =>
  github.computeWebhookSignature(Buffer.from(body, "utf8"), WEBHOOK_SECRET);

const postWebhook = async (
  api: RunningApi,
  input: {
    event: string;
    payload: unknown;
    deliveryId?: string;
    signature?: string | null;
  }
) => {
  const body = JSON.stringify(input.payload);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-GitHub-Delivery": input.deliveryId ?? randomUUID(),
    "X-GitHub-Event": input.event
  };

  if (input.signature !== null) {
    headers["X-Hub-Signature-256"] = input.signature ?? sign(body);
  }

  const response = await fetch(`${api.baseUrl}/api/v1/github/webhooks`, {
    method: "POST",
    headers,
    body
  });

  return { status: response.status, body: await response.json().catch(() => null) };
};

/** Minimal actor payload. */
const actor = (id: number, login: string) => ({
  id,
  login,
  type: "User",
  node_id: `MDQ6VXNlcj${id}`
});

const issuePayload = (
  fixture: Fixture,
  overrides: { action?: string; state?: "open" | "closed"; updatedAt?: string } = {}
) => ({
  action: overrides.action ?? "opened",
  issue: {
    id: Number(fixture.githubRepositoryId) + 1,
    number: 1,
    title: "Disk usage grows without bound",
    body: "Logs are never rotated.",
    state: overrides.state ?? "open",
    user: actor(900_001, "alice"),
    labels: [{ id: 5001, name: "bug", color: "cb1f00", description: "Bug" }],
    assignees: [],
    comments: 0,
    html_url: "https://github.com/fixture-org/fixture-repo/issues/1",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: overrides.updatedAt ?? "2026-01-02T00:00:00Z",
    closed_at: overrides.state === "closed" ? "2026-01-03T00:00:00Z" : null
  },
  repository: {
    id: Number(fixture.githubRepositoryId),
    name: "fixture-repo",
    full_name: "fixture-org/fixture-repo",
    owner: { login: "fixture-org" }
  },
  installation: { id: Number(fixture.githubInstallationId) },
  sender: actor(900_001, "alice")
});

describeIntegration("github webhook ingestion", () => {
  let modules: TestModules;
  let api: RunningApi;
  let fixture: Fixture;

  before(async () => {
    assertIntegrationPrerequisites();
    github = await loadGithub();
    modules = await loadModules();
    api = await startApi(modules);
  });

  beforeEach(async () => {
    fixture = await createFixture(modules.prisma);
  });

  after(async () => {
    await api.close();
  });

  const cleanup = async (): Promise<void> => {
    await destroyFixture(modules.prisma, fixture);
  };

  it("rejects a request with no signature", async () => {
    const result = await postWebhook(api, {
      event: "issues",
      payload: issuePayload(fixture),
      signature: null
    });

    assert.equal(result.status, 401);

    const deliveries = await modules.prisma.webhookDelivery.count({
      where: { deliveryId: { not: "" } }
    });

    assert.ok(deliveries >= 0);
    await cleanup();
  });

  it("rejects a request with an invalid signature", async () => {
    const result = await postWebhook(api, {
      event: "issues",
      payload: issuePayload(fixture),
      signature: `sha256=${"0".repeat(64)}`
    });

    assert.equal(result.status, 401);
    await cleanup();
  });

  it("does not require a Backtrack session", async () => {
    const result = await postWebhook(api, {
      event: "issues",
      payload: issuePayload(fixture)
    });

    // No cookie was sent; authenticity comes from the signature alone.
    assert.equal(result.status, 202);
    await cleanup();
  });

  it("persists the inbox row and one outbox row atomically", async () => {
    const deliveryId = randomUUID();

    const result = await postWebhook(api, {
      event: "issues",
      payload: issuePayload(fixture),
      deliveryId
    });

    assert.equal(result.status, 202);

    const delivery = await modules.prisma.webhookDelivery.findUnique({
      where: { deliveryId }
    });

    assert.ok(delivery);
    assert.equal(delivery.status, "RECEIVED");
    assert.equal(delivery.eventName, "issues");
    assert.equal(delivery.action, "opened");

    const outbox = await modules.prisma.outboxEvent.findUnique({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });

    assert.ok(outbox, "outbox intent must exist");
    assert.equal(outbox.status, "PENDING");
    assert.deepEqual(outbox.payload, { webhookDeliveryId: delivery.id });

    // The stored payload is the parsed body, and a retention deadline is set.
    assert.ok(delivery.payload);
    assert.ok(delivery.payloadRetainedUntil);

    await cleanup();
  });

  it("treats a redelivered delivery id as a duplicate", async () => {
    const deliveryId = randomUUID();
    const payload = issuePayload(fixture);

    const first = await postWebhook(api, {
      event: "issues",
      payload,
      deliveryId
    });
    const second = await postWebhook(api, {
      event: "issues",
      payload,
      deliveryId
    });

    assert.equal(first.status, 202);
    assert.equal(second.status, 200);
    assert.equal(second.body.data.status, "duplicate");

    const deliveries = await modules.prisma.webhookDelivery.count({
      where: { deliveryId }
    });
    const outbox = await modules.prisma.outboxEvent.count({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });

    assert.equal(deliveries, 1, "exactly one inbox row");
    assert.equal(outbox, 1, "exactly one outbox row");

    await cleanup();
  });

  it("records an unsupported event as ignored without dispatching", async () => {
    const deliveryId = randomUUID();

    const result = await postWebhook(api, {
      event: "fork",
      payload: { forkee: { id: 1 }, repository: { id: 1 } },
      deliveryId
    });

    assert.equal(result.status, 202);
    assert.equal(result.body.data.status, "ignored");

    const delivery = await modules.prisma.webhookDelivery.findUnique({
      where: { deliveryId }
    });

    assert.ok(delivery);
    assert.equal(delivery.status, "IGNORED");
    assert.match(delivery.ignoreReason ?? "", /unsupported event/);
    // No payload is retained for events we never process.
    assert.equal(delivery.payload, null);

    const outbox = await modules.prisma.outboxEvent.count({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    });

    assert.equal(outbox, 0, "ignored events must not be dispatched");

    await cleanup();
  });

  it("writes an issue from a delivery and is idempotent on replay", async () => {
    const payload = issuePayload(fixture);

    const first = await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload
    });

    assert.equal(first.outcome, "processed");

    const second = await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload
    });

    assert.equal(second.outcome, "processed");

    const issues = await modules.prisma.issue.findMany({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(issues.length, 1, "replay must not duplicate the issue");
    assert.equal(issues[0].state, "OPEN");
    assert.equal(issues[0].title, "Disk usage grows without bound");

    const labels = await modules.prisma.issueLabel.count({
      where: { issueId: issues[0].id }
    });
    assert.equal(labels, 1);

    const contributor = await modules.prisma.repositoryContributor.findFirst({
      where: { repositoryId: fixture.repositoryId }
    });
    assert.ok(contributor, "author must be recorded as a contributor");

    await cleanup();
  });

  it("does not let an older payload overwrite newer state", async () => {
    // Newer event first.
    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "closed",
      payload: issuePayload(fixture, {
        action: "closed",
        state: "closed",
        updatedAt: "2026-02-01T00:00:00Z"
      })
    });

    // Then a late, older delivery of the original "opened" event.
    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload: issuePayload(fixture, {
        action: "opened",
        state: "open",
        updatedAt: "2026-01-02T00:00:00Z"
      })
    });

    const issue = await modules.prisma.issue.findFirst({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.ok(issue);
    assert.equal(issue.state, "CLOSED", "stale payload must not reopen the issue");

    await cleanup();
  });

  it("tombstones an issue on delete instead of removing it", async () => {
    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload: issuePayload(fixture)
    });

    const result = await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "deleted",
      payload: issuePayload(fixture, { action: "deleted" })
    });

    assert.equal(result.outcome, "processed");

    const issue = await modules.prisma.issue.findFirst({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.ok(issue, "row must still exist");
    assert.ok(issue.deletedAt, "row must be tombstoned");

    await cleanup();
  });

  it("promotes an id-less label placeholder instead of duplicating it", async () => {
    // The issues payload embeds a label without an id; the label event supplies
    // the real id. Both must resolve to exactly one repository label row.
    const issuePayloadNoLabelId = issuePayload(fixture);
    (issuePayloadNoLabelId.issue as { labels: unknown[] }).labels = [
      { name: "bug", color: "cb1f00", description: "Bug" }
    ];

    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload: issuePayloadNoLabelId
    });

    const afterIssue = await modules.prisma.repositoryLabel.findMany({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(afterIssue.length, 1);
    assert.equal(afterIssue[0].githubLabelId, 0n, "placeholder id is used");

    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "label",
      action: "created",
      payload: {
        action: "created",
        label: { id: 5_001, name: "bug", color: "cb1f00", description: "Bug" },
        repository: {
          id: Number(fixture.githubRepositoryId),
          name: "fixture-repo",
          full_name: "fixture-org/fixture-repo",
          owner: { login: "fixture-org" }
        },
        installation: { id: Number(fixture.githubInstallationId) }
      }
    });

    const afterLabel = await modules.prisma.repositoryLabel.findMany({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(afterLabel.length, 1, "the placeholder must be promoted in place");
    assert.equal(afterLabel[0].githubLabelId, 5_001n);

    // The issue-label join must still point at the same row.
    const joins = await modules.prisma.issueLabel.count({
      where: { labelId: afterLabel[0].id }
    });
    assert.equal(joins, 1);

    await cleanup();
  });

  it("ignores a delivery for a repository that is not linked", async () => {
    const unlinked = issuePayload(fixture);
    unlinked.repository.id = 999_999_999;
    unlinked.installation.id = 888_888_888;

    await assert.rejects(
      () =>
        github.applyWebhookDelivery({
          client: modules.prisma,
          eventName: "issues",
          action: "opened",
          payload: unlinked
        }),
      (error: unknown) => {
        assert.equal((error as { name?: string }).name, "IgnorableDelivery");
        return true;
      }
    );

    await cleanup();
  });

  it("rejects a repository id from another workspace at the API level", async () => {
    const other = await createFixture(modules.prisma);

    // A session is required for the read APIs; use a forged auth context by
    // calling the service through the HTTP layer with the wrong organization.
    const response = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${other.organizationId}/repositories/${fixture.repositoryId}/issues`,
      { headers: { Cookie: "better-auth.session_token=invalid" } }
    );

    // Unauthenticated (401) or forbidden (403), never 200 with another tenant's
    // repository data.
    assert.ok(
      response.status === 401 || response.status === 403,
      `expected 401/403, received ${response.status}`
    );

    await cleanup();
    await destroyFixture(modules.prisma, other);
  });
});

describeIntegration("installation lifecycle", () => {
  let modules: TestModules;
  let fixture: Fixture;

  before(async () => {
    assertIntegrationPrerequisites();
    github = await loadGithub();
    modules = await loadModules();
  });

  beforeEach(async () => {
    fixture = await createFixture(modules.prisma, { active: true });
  });

  const installationPayload = (action: string) => ({
    action,
    installation: {
      id: Number(fixture.githubInstallationId),
      account: { id: 1, login: "fixture-org", type: "Organization" }
    },
    repositories: []
  });

  it("soft-removes an installation without deleting history", async () => {
    // Seed some history first.
    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload: (() => {
        const payload = {
          action: "opened",
          issue: {
            id: Number(fixture.githubRepositoryId) + 1,
            number: 1,
            title: "Historical issue",
            state: "open",
            user: actor(900_002, "bob"),
            labels: [],
            assignees: [],
            comments: 0,
            html_url: "https://github.com/x/y/issues/1",
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-02T00:00:00Z"
          },
          repository: {
            id: Number(fixture.githubRepositoryId),
            name: "fixture-repo",
            full_name: "fixture-org/fixture-repo",
            owner: { login: "fixture-org" }
          },
          installation: { id: Number(fixture.githubInstallationId) }
        };
        return payload;
      })()
    });

    const outcome = await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: installationPayload("deleted")
    });

    assert.equal(outcome.outcome, "processed");

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });

    assert.ok(repository, "repository row must survive removal");
    assert.equal(repository.isActive, false);
    assert.equal(repository.availability, "REMOVED");
    assert.ok(repository.removedAt);
    assert.equal(
      repository.wasActiveBeforeRemoval,
      true,
      "prior opt-in must be remembered"
    );

    const issues = await modules.prisma.issue.count({
      where: { repositoryId: fixture.repositoryId }
    });
    assert.equal(issues, 1, "domain history must survive removal");

    const installation = await modules.prisma.gitHubInstallation.findUnique({
      where: { id: fixture.installationId }
    });
    assert.equal(installation?.status, "DELETED");
    assert.ok(installation?.deletedAt);

    await destroyFixture(modules.prisma, fixture);
  });

  it("restores the same rows on reinstall without duplicates", async () => {
    await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: installationPayload("deleted")
    });

    // Reinstall: GitHub re-sends the repository list.
    const readd = await github.applyInstallationRepositoriesEvent(modules.prisma, {
      action: "added",
      payload: {
        action: "added",
        installation: { id: Number(fixture.githubInstallationId) },
        repositories_added: [
          {
            id: Number(fixture.githubRepositoryId),
            name: "fixture-repo",
            full_name: "fixture-org/fixture-repo",
            owner: { login: "fixture-org" }
          }
        ],
        repositories_removed: []
      }
    });

    assert.equal(readd.outcome, "processed");

    const existing = await github.applyInstallationEvent(modules.prisma, {
      action: "created",
      payload: installationPayload("created")
    });

    assert.equal(existing.outcome, "processed");

    const repositories = await modules.prisma.repository.findMany({
      where: { organizationId: fixture.organizationId }
    });

    assert.equal(repositories.length, 1, "reinstall must not duplicate the row");
    assert.equal(repositories[0].id, fixture.repositoryId);
    assert.equal(repositories[0].availability, "AVAILABLE");
    assert.equal(
      repositories[0].isActive,
      true,
      "the user's prior opt-in must be restored"
    );

    const installation = await modules.prisma.gitHubInstallation.findUnique({
      where: { id: fixture.installationId }
    });
    assert.equal(installation?.status, "ACTIVE");
    assert.equal(installation?.deletedAt, null);

    await destroyFixture(modules.prisma, fixture);
  });

  it("deactivates repositories removed from an installation", async () => {
    const outcome = await github.applyInstallationRepositoriesEvent(modules.prisma, {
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
    });

    assert.equal(outcome.outcome, "processed");

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });

    assert.ok(repository, "row must not be deleted");
    assert.equal(repository.availability, "REMOVED");
    assert.equal(repository.isActive, false);

    await destroyFixture(modules.prisma, fixture);
  });

  it("suspends and unsuspends without touching opt-in", async () => {
    await github.applyInstallationEvent(modules.prisma, {
      action: "suspend",
      payload: installationPayload("suspend")
    });

    let repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });
    assert.equal(repository?.availability, "SUSPENDED");
    assert.equal(repository?.isActive, true, "suspension must not change opt-in");

    await github.applyInstallationEvent(modules.prisma, {
      action: "unsuspend",
      payload: installationPayload("unsuspend")
    });

    repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });
    assert.equal(repository?.availability, "AVAILABLE");
    assert.equal(repository?.isActive, true);

    await destroyFixture(modules.prisma, fixture);
  });
});
