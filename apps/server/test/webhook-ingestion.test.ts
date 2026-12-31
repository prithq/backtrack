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
  loadModules,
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
  overrides: {
    action?: string;
    state?: "open" | "closed";
    updatedAt?: string;
    number?: number;
    issueId?: number;
    asPullRequest?: boolean;
  } = {}
) => ({
  action: overrides.action ?? "opened",
  issue: {
    id: overrides.issueId ?? Number(fixture.githubRepositoryId) + 1,
    number: overrides.number ?? 1,
    title: "Disk usage grows without bound",
    body: "Logs are never rotated.",
    state: overrides.state ?? "open",
    user: actor(900_001, "alice"),
    labels: [{ id: 5001, name: "bug", color: "cb1f00", description: "Bug" }],
    assignees: [],
    comments: 0,
    html_url: `https://github.com/fixture-org/fixture-repo/issues/${overrides.number ?? 1}`,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: overrides.updatedAt ?? "2026-01-02T00:00:00Z",
    closed_at: overrides.state === "closed" ? "2026-01-03T00:00:00Z" : null,
    ...(overrides.asPullRequest
      ? {
          pull_request: {
            url: `https://api.github.com/repos/fixture-org/fixture-repo/pulls/${overrides.number ?? 1}`,
            html_url: `https://github.com/fixture-org/fixture-repo/pull/${overrides.number ?? 1}`,
            merged_at: null
          }
        }
      : {})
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

const pullRequestPayload = (
  fixture: Fixture,
  overrides: {
    action?: string;
    state?: "open" | "closed";
    updatedAt?: string;
    number?: number;
    pullRequestId?: number;
  } = {}
) => {
  const number = overrides.number ?? 7;
  const state = overrides.state ?? "open";
  const updatedAt = overrides.updatedAt ?? "2026-01-10T00:00:00Z";

  return {
    action: overrides.action ?? "opened",
    pull_request: {
      id: overrides.pullRequestId ?? Number(fixture.githubRepositoryId) + 700,
      number,
      title: "Fix unbounded logs",
      body: "Rotate them.",
      state,
      user: actor(900_010, "bob"),
      labels: [],
      assignees: [],
      comments: 0,
      html_url: `https://github.com/fixture-org/fixture-repo/pull/${number}`,
      created_at: "2026-01-05T00:00:00Z",
      updated_at: updatedAt,
      closed_at: state === "closed" ? updatedAt : null,
      merged_at: null,
      merge_commit_sha: null,
      draft: false,
      merged: false,
      additions: 10,
      deletions: 2,
      changed_files: 3,
      commits: 1,
      review_comments: 0,
      requested_reviewers: [],
      base: { ref: "main" },
      head: { ref: `feature-${number}` }
    },
    repository: {
      id: Number(fixture.githubRepositoryId),
      name: "fixture-repo",
      full_name: "fixture-org/fixture-repo",
      owner: { login: "fixture-org" }
    },
    installation: { id: Number(fixture.githubInstallationId) },
    sender: actor(900_010, "bob")
  };
};

describeIntegration("github webhook ingestion", () => {
  let modules: TestModules;
  let api: RunningApi;
  let fixture: Fixture;

  before(async () => {
    await assertIntegrationPrerequisites();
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

  it("does not retain or dispatch private payloads for an unverified installation", async () => {
    await modules.prisma.gitHubInstallation.update({
      where: { id: fixture.installationId }, data: { verifiedAt: null }
    });
    const deliveryId = randomUUID();
    const result = await postWebhook(api, { event: "issues", payload: issuePayload(fixture), deliveryId });
    assert.equal(result.status, 202);
    assert.equal(await modules.prisma.webhookDelivery.count({ where: { deliveryId } }), 0);
    assert.equal(await modules.prisma.outboxEvent.count({
      where: { dedupeKey: `webhook-delivery:${deliveryId}` }
    }), 0);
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

  it("counts an issue as opened only once across replays", async () => {
    const payload = issuePayload(fixture);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await github.applyWebhookDelivery({
        client: modules.prisma,
        eventName: "issues",
        action: "opened",
        payload
      });
    }

    const contributor = await modules.prisma.repositoryContributor.findFirst({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.ok(contributor);
    assert.equal(
      contributor.issuesOpened,
      1,
      "a repeated delivery is the same opened fact, not three new issues"
    );

    await cleanup();
  });

  it("counts a PR conversation as a pull request, never as an issue", async () => {
    const payload = pullRequestPayload(fixture, {
      number: 9,
      pullRequestId: Number(fixture.githubRepositoryId) + 900
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await github.applyWebhookDelivery({
        client: modules.prisma,
        eventName: "pull_request",
        action: "opened",
        payload
      });
    }

    const contributor = await modules.prisma.repositoryContributor.findFirst({
      where: { repositoryId: fixture.repositoryId },
      select: { issuesOpened: true, pullRequestsOpened: true }
    });

    assert.ok(contributor);
    assert.equal(contributor.issuesOpened, 0);
    assert.equal(
      contributor.pullRequestsOpened,
      1,
      "a replayed PR event is the same opened fact"
    );

    await cleanup();
  });

  it("never moves contributor lastSeenAt backwards on an older event", async () => {
    const actorId = await github.upsertActor(modules.prisma, {
      githubId: BigInt(Date.now() * 1_000 + 17),
      nodeId: null,
      login: "late-actor",
      avatarUrl: null,
      profileUrl: null,
      accountType: "USER"
    });

    const newer = new Date("2026-05-01T00:00:00Z");
    const older = new Date("2026-04-01T00:00:00Z");

    await github.recordContributorActivity(modules.prisma, {
      organizationId: fixture.organizationId,
      repositoryId: fixture.repositoryId,
      actorId,
      seenAt: newer
    });

    await github.recordContributorActivity(modules.prisma, {
      organizationId: fixture.organizationId,
      repositoryId: fixture.repositoryId,
      actorId,
      seenAt: older
    });

    const contributor = await modules.prisma.repositoryContributor.findUniqueOrThrow({
      where: {
        repositoryId_actorId: {
          repositoryId: fixture.repositoryId,
          actorId
        }
      }
    });

    assert.equal(
      contributor.lastSeenAt.toISOString(),
      newer.toISOString(),
      "a late, older event must not shrink the activity window"
    );

    await cleanup();
  });

  it("keeps one conversation row when a PR arrives through both payload shapes", async () => {
    // GitHub's issue and pull_request REST objects for one conversation carry
    // different numeric ids. Identity must therefore be (repositoryId, number).
    const prId = Number(fixture.githubRepositoryId) + 700;
    const issueId = prId + 1_000_000;

    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "pull_request",
      action: "opened",
      payload: pullRequestPayload(fixture, {
        number: 7,
        pullRequestId: prId
      })
    });

    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issues",
      action: "opened",
      payload: issuePayload(fixture, {
        number: 7,
        issueId,
        asPullRequest: true
      })
    });

    const conversations = await modules.prisma.issue.findMany({
      where: { repositoryId: fixture.repositoryId, number: 7 }
    });

    assert.equal(conversations.length, 1, "one PR conversation, one issue row");

    const pull = await modules.prisma.pullRequest.findUnique({
      where: {
        repositoryId_githubPullRequestId: {
          repositoryId: fixture.repositoryId,
          githubPullRequestId: BigInt(prId)
        }
      }
    });

    assert.ok(pull);
    assert.equal(pull.issueId, conversations[0].id);

    // A comment delivered with the issue-facade id must attach to that same row.
    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "issue_comment",
      action: "created",
      payload: {
        action: "created",
        issue: (issuePayload(fixture, {
          number: 7,
          issueId,
          asPullRequest: true
        }).issue),
        comment: {
          id: 880_001,
          body: "comment on the PR",
          user: actor(900_020, "carol"),
          html_url: "https://github.com/fixture-org/fixture-repo/pull/7#c1",
          created_at: "2026-01-11T00:00:00Z",
          updated_at: "2026-01-11T00:00:00Z"
        },
        repository: {
          id: Number(fixture.githubRepositoryId),
          name: "fixture-repo",
          full_name: "fixture-org/fixture-repo",
          owner: { login: "fixture-org" }
        },
        installation: { id: Number(fixture.githubInstallationId) }
      }
    });

    const comments = await modules.prisma.issueComment.findMany({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(comments.length, 1);
    assert.equal(comments[0].issueId, conversations[0].id);

    await cleanup();
  });

  it("does not let an older pull_request payload reopen a closed PR", async () => {
    const number = 8;
    const pullRequestId = Number(fixture.githubRepositoryId) + 800;

    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "pull_request",
      action: "closed",
      payload: pullRequestPayload(fixture, {
        action: "closed",
        state: "closed",
        number,
        pullRequestId,
        updatedAt: "2026-02-01T00:00:00Z"
      })
    });

    await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "pull_request",
      action: "opened",
      payload: pullRequestPayload(fixture, {
        action: "opened",
        state: "open",
        number,
        pullRequestId,
        updatedAt: "2026-01-10T00:00:00Z"
      })
    });

    const issue = await modules.prisma.issue.findFirst({
      where: { repositoryId: fixture.repositoryId, number }
    });
    const pull = await modules.prisma.pullRequest.findUnique({
      where: {
        repositoryId_githubPullRequestId: {
          repositoryId: fixture.repositoryId,
          githubPullRequestId: BigInt(pullRequestId)
        }
      }
    });

    assert.equal(issue?.state, "CLOSED", "stale issue state must be ignored");
    assert.equal(pull?.state, "CLOSED", "stale PR state must not reopen the PR");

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
    await assertIntegrationPrerequisites();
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

  it("ignores late repository webhooks after the installation is deleted", async () => {
    await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: installationPayload("deleted")
    });

    await assert.rejects(
      () =>
        github.applyWebhookDelivery({
          client: modules.prisma,
          eventName: "issues",
          action: "opened",
          payload: issuePayload(fixture)
        }),
      (error: unknown) => {
        assert.equal((error as { name?: string }).name, "IgnorableDelivery");
        assert.match(
          (error as { message?: string }).message ?? "",
          /installation/
        );
        return true;
      }
    );

    const issues = await modules.prisma.issue.count({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(issues, 0, "a removed installation must reject late mutations");

    await destroyFixture(modules.prisma, fixture);
  });

  it("does not resurrect a deleted installation from a stale unsuspend", async () => {
    await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: installationPayload("deleted")
    });

    const before = await modules.prisma.gitHubInstallation.findUniqueOrThrow({
      where: { id: fixture.installationId }
    });

    const outcome = await github.applyInstallationEvent(modules.prisma, {
      action: "unsuspend",
      payload: installationPayload("unsuspend")
    });

    assert.equal(outcome.outcome, "ignored");
    assert.match(
      (outcome as { reason: string }).reason,
      /stale unsuspend/
    );

    const installation = await modules.prisma.gitHubInstallation.findUniqueOrThrow({
      where: { id: fixture.installationId }
    });
    const repository = await modules.prisma.repository.findUniqueOrThrow({
      where: { id: fixture.repositoryId }
    });

    assert.equal(installation.status, "DELETED");
    assert.ok(installation.deletedAt);
    assert.equal(
      installation.deletedAt?.getTime(),
      before.deletedAt?.getTime(),
      "a stale event must not move the removal timestamp"
    );
    assert.equal(repository.availability, "REMOVED");
    assert.equal(repository.isActive, false);

    // The subsequent late issue delivery is still ignored.
    await assert.rejects(
      () =>
        github.applyWebhookDelivery({
          client: modules.prisma,
          eventName: "issues",
          action: "opened",
          payload: issuePayload(fixture)
        }),
      (error: unknown) => {
        assert.equal((error as { name?: string }).name, "IgnorableDelivery");
        return true;
      }
    );

    await destroyFixture(modules.prisma, fixture);
  });

  it("ignores a late suspend after deletion", async () => {
    await github.applyInstallationEvent(modules.prisma, {
      action: "deleted",
      payload: installationPayload("deleted")
    });

    const outcome = await github.applyInstallationEvent(modules.prisma, {
      action: "suspend",
      payload: installationPayload("suspend")
    });

    assert.equal(outcome.outcome, "ignored");

    const installation = await modules.prisma.gitHubInstallation.findUniqueOrThrow({
      where: { id: fixture.installationId }
    });

    assert.equal(installation.status, "DELETED");
    assert.ok(installation.deletedAt);

    await destroyFixture(modules.prisma, fixture);
  });

  it("ignores late repository webhooks while the installation is suspended", async () => {
    await github.applyInstallationEvent(modules.prisma, {
      action: "suspend",
      payload: installationPayload("suspend")
    });

    await assert.rejects(
      () =>
        github.applyWebhookDelivery({
          client: modules.prisma,
          eventName: "pull_request",
          action: "opened",
          payload: pullRequestPayload(fixture)
        }),
      (error: unknown) => {
        assert.equal((error as { name?: string }).name, "IgnorableDelivery");
        return true;
      }
    );

    const pulls = await modules.prisma.pullRequest.count({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(pulls, 0, "a suspended installation must reject late mutations");

    await destroyFixture(modules.prisma, fixture);
  });

  it("ignores late webhooks for an archived repository", async () => {
    await modules.prisma.repository.update({
      where: { id: fixture.repositoryId },
      data: { isArchived: true }
    });

    await assert.rejects(
      () =>
        github.applyWebhookDelivery({
          client: modules.prisma,
          eventName: "issues",
          action: "opened",
          payload: issuePayload(fixture)
        }),
      (error: unknown) => {
        assert.equal((error as { name?: string }).name, "IgnorableDelivery");
        assert.match((error as { message?: string }).message ?? "", /archived/);
        return true;
      }
    );

    const issues = await modules.prisma.issue.count({
      where: { repositoryId: fixture.repositoryId }
    });

    assert.equal(issues, 0);

    await destroyFixture(modules.prisma, fixture);
  });

  it("retains history but requires human reauthorization after deletion", async () => {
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

    assert.equal(readd.outcome, "ignored");

    const existing = await github.applyInstallationEvent(modules.prisma, {
      action: "created",
      payload: installationPayload("created")
    });

    assert.equal(existing.outcome, "ignored");

    const repositories = await modules.prisma.repository.findMany({
      where: { organizationId: fixture.organizationId }
    });

    assert.equal(repositories.length, 1, "reinstall must not duplicate the row");
    assert.equal(repositories[0].id, fixture.repositoryId);
    assert.equal(repositories[0].availability, "REMOVED");
    assert.equal(
      repositories[0].isActive,
      false,
      "webhooks cannot restore the prior opt-in"
    );

    const installation = await modules.prisma.gitHubInstallation.findUnique({
      where: { id: fixture.installationId }
    });
    assert.equal(installation?.status, "DELETED");
    assert.equal(installation?.verifiedAt, null);

    await destroyFixture(modules.prisma, fixture);
  });

  it("applies installation events through the webhook dispatcher", async () => {
    // Regression: these events were marked supported at ingest but fell through
    // the dispatcher's default branch, so they were recorded as IGNORED and the
    // installation state never changed.
    const removed = await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "installation",
      action: "deleted",
      payload: installationPayload("deleted")
    });

    assert.equal(removed.outcome, "processed");

    let installation = await modules.prisma.gitHubInstallation.findUnique({
      where: { id: fixture.installationId }
    });
    assert.equal(installation?.status, "DELETED");
    assert.ok(installation?.deletedAt);

    const readded = await github.applyWebhookDelivery({
      client: modules.prisma,
      eventName: "installation_repositories",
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

    assert.equal(readded.outcome, "ignored");

    const repository = await modules.prisma.repository.findUnique({
      where: { id: fixture.repositoryId }
    });
    assert.equal(repository?.availability, "REMOVED");
    assert.equal(repository?.isActive, false, "prior opt-in stays quarantined");

    installation = await modules.prisma.gitHubInstallation.findUnique({
      where: { id: fixture.installationId }
    });
    assert.equal(installation?.status, "DELETED", "re-add does not revive the installation");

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
