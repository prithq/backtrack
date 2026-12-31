import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import type { InstallationOctokit } from "@backtrack/github";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  loadModules,
  verifiedInstallation,
  uniqueEmail,
  uniqueId,
  uniqueSlug,
  type TestModules
} from "./helpers.js";

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

interface RunningApi {
  baseUrl: string;
  close: () => Promise<void>;
}

interface Session {
  cookie: string;
  userId: string;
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

const signUp = async (baseUrl: string): Promise<Session> => {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uniqueEmail(),
      password: "SuperSecret123!",
      name: "Action Tester"
    })
  });
  assert.equal(response.status, 200, await response.clone().text());
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const body = (await response.json()) as { user: { id: string } };
  return { cookie, userId: body.user.id };
};

describeIntegration("write-safe triage api", () => {
  let modules: TestModules;
  let github: typeof import("@backtrack/github");
  let api: RunningApi;
  let session: Session;
  let organizationId: string;
  let installationId: string;
  let repositoryId: string;
  let issueId: string;
  let issueUpdatedAt: Date;

  const headers = (idempotencyKey?: string) => ({
    "Content-Type": "application/json",
    Cookie: session.cookie,
    ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {})
  });

  const post = (path: string, body: unknown, key?: string) =>
    fetch(`${api.baseUrl}${path}`, {
      method: "POST",
      headers: headers(key),
      body: JSON.stringify(body)
    });

  const get = (path: string, cookie = session.cookie) =>
    fetch(`${api.baseUrl}${path}`, { headers: { Cookie: cookie } });

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    github = await import("@backtrack/github");
    api = await startApi(modules);
    session = await signUp(api.baseUrl);

    const workspace = await fetch(`${api.baseUrl}/api/v1/workspaces`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ name: "Actions", slug: uniqueSlug("actions") })
    });
    assert.equal(workspace.status, 201, await workspace.clone().text());
    organizationId = ((await workspace.json()) as { data: { id: string } }).data.id;

    installationId = uniqueId("inst");
    await modules.prisma.gitHubInstallation.create({
      data: {
        id: installationId,
        githubInstallationId: BigInt(Date.now() * 1_000),
        organizationId,
        accountLogin: "actions-org",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(session.userId),
        permissions: { issues: "write", metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });

    const repository = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + 1),
        installationId,
        organizationId,
        name: "actions-repo",
        fullName: "actions-org/actions-repo",
        ownerLogin: "actions-org",
        defaultBranch: "main",
        htmlUrl: "https://github.com/actions-org/actions-repo",
        isActive: true,
        availability: "AVAILABLE"
      }
    });
    repositoryId = repository.id;

    issueUpdatedAt = new Date();
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 2),
        number: 101,
        title: "Close me",
        state: "OPEN",
        htmlUrl: "https://github.com/actions-org/actions-repo/issues/101",
        remoteCreatedAt: new Date(Date.now() - 86_400_000),
        remoteUpdatedAt: issueUpdatedAt
      }
    });
    issueId = issue.id;

    await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 20),
        number: 102,
        title: "Second open issue",
        state: "OPEN",
        htmlUrl: "https://github.com/actions-org/actions-repo/issues/102",
        remoteCreatedAt: new Date(Date.now() - 2 * 86_400_000),
        remoteUpdatedAt: new Date(Date.now() - 86_400_000)
      }
    });
    await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 21),
        number: 103,
        title: "Already closed",
        state: "CLOSED",
        htmlUrl: "https://github.com/actions-org/actions-repo/issues/103",
        remoteCreatedAt: new Date(Date.now() - 3 * 86_400_000),
        remoteUpdatedAt: new Date(Date.now() - 2 * 86_400_000),
        remoteClosedAt: new Date(Date.now() - 2 * 86_400_000)
      }
    });
    const pullIssue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 22),
        number: 104,
        title: "A pull request, not an issue",
        state: "OPEN",
        htmlUrl: "https://github.com/actions-org/actions-repo/pull/104",
        remoteCreatedAt: new Date(Date.now() - 4 * 86_400_000),
        remoteUpdatedAt: new Date(Date.now() - 86_400_000)
      }
    });
    await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 24),
        number: 105,
        title: "Another open issue",
        state: "OPEN",
        htmlUrl: "https://github.com/actions-org/actions-repo/issues/105",
        remoteCreatedAt: new Date(Date.now() - 5 * 86_400_000),
        remoteUpdatedAt: new Date(Date.now() - 2 * 86_400_000)
      }
    });
    await modules.prisma.pullRequest.create({
      data: {
        issueId: pullIssue.id,
        organizationId,
        repositoryId,
        githubPullRequestId: BigInt(Date.now() * 1_000 + 23),
        state: "OPEN",
        draft: false,
        baseRef: "main",
        headRef: "bulk",
        htmlUrl: "https://github.com/actions-org/actions-repo/pull/104",
        remoteCreatedAt: new Date(Date.now() - 4 * 86_400_000),
        remoteUpdatedAt: new Date(Date.now() - 86_400_000)
      }
    });
  });

  after(async () => {
    await api.close();
    await modules.prisma.organization.deleteMany({ where: { id: organizationId } });
    await modules.prisma.user.deleteMany({ where: { id: session.userId } });
  });

  const basePath = () =>
    `/api/v1/workspaces/${organizationId}/repositories/${repositoryId}/actions`;

  it("reports capabilities from stored installation permissions", async () => {
    const response = await get(`${basePath()}/capabilities`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      data: {
        installation: { permissionsKnown: boolean };
        actions: { action: string; available: boolean; reversible: boolean }[];
      };
    };

    assert.equal(body.data.installation.permissionsKnown, true);
    assert.equal(
      body.data.actions.find((entry) => entry.action === "issue.close")?.available,
      true
    );
    assert.equal(
      body.data.actions.find((entry) => entry.action === "issue.close")?.reversible,
      true
    );
    assert.equal(
      body.data.actions.some((entry) => entry.action === "pull.close"),
      true
    );
    assert.equal(
      body.data.actions.some((entry) => entry.action.startsWith("review.")),
      false
    );
  });

  it("requires an idempotency key and validates the body", async () => {
    const missingKey = await post(basePath(), {
      action: "issue.close",
      targetType: "issue",
      number: 101
    });
    assert.equal(missingKey.status, 400);

    const invalidAction = await post(
      basePath(),
      { action: "issue.delete", targetType: "issue", number: 101 },
      uniqueId("key")
    );
    assert.equal(invalidAction.status, 400);
  });

  it("rejects a stale expected update timestamp", async () => {
    const response = await post(
      basePath(),
      {
        action: "issue.close",
        targetType: "issue",
        number: 101,
        expectedUpdatedAt: new Date(issueUpdatedAt.getTime() - 60_000).toISOString()
      },
      uniqueId("key")
    );
    assert.equal(response.status, 409);
    const body = (await response.json()) as { code: string };
    assert.equal(body.code, "STALE_STATE");
  });

  it("creates one durable action and reports a duplicate idempotency key", async () => {
    const key = uniqueId("key");
    const payload = {
      action: "issue.close",
      targetType: "issue",
      number: 101,
      expectedUpdatedAt: issueUpdatedAt.toISOString()
    };

    const first = await post(basePath(), payload, key);
    assert.equal(first.status, 202, await first.clone().text());
    const firstBody = (await first.json()) as {
      data: { id: string; status: string; action: string };
      meta: { replayed: boolean };
    };
    assert.equal(firstBody.data.status, "pending");
    assert.equal(firstBody.data.action, "issue.close");
    assert.equal(firstBody.meta.replayed, false);

    const outbox = await modules.prisma.outboxEvent.findUnique({
      where: { dedupeKey: `action:${firstBody.data.id}` }
    });
    assert.ok(outbox);
    assert.equal(outbox.eventType, "github.action.requested");

    const duplicate = await post(basePath(), payload, key);
    assert.equal(duplicate.status, 200);
    const duplicateBody = (await duplicate.json()) as {
      data: { id: string };
      meta: { replayed: boolean };
    };
    assert.equal(duplicateBody.data.id, firstBody.data.id);
    assert.equal(duplicateBody.meta.replayed, true);

    const conflicting = await post(
      basePath(),
      {
        action: "issue.reopen",
        targetType: "issue",
        number: 101
      },
      key
    );
    assert.equal(conflicting.status, 409);
    assert.equal(
      ((await conflicting.json()) as { code: string }).code,
      "IDEMPOTENCY_CONFLICT"
    );
  });

  it("lists and reads the audit record", async () => {
    const list = await get(`${basePath()}?number=101`);
    assert.equal(list.status, 200);
    const body = (await list.json()) as {
      data: { items: { id: string; action: string; actor: { id: string } }[] };
    };
    assert.equal(body.data.items.length, 1);
    assert.equal(body.data.items[0]!.action, "issue.close");
    assert.equal(body.data.items[0]!.actor.id, session.userId);

    const detail = await get(`${basePath()}/${body.data.items[0]!.id}`);
    assert.equal(detail.status, 200);
  });

  it("previews bulk actions with per-issue eligibility and skip reasons", async () => {
    const response = await post(`${basePath()}/bulk/preview`, {
      action: "issue.close",
      targets: [
        { number: 102 },
        { number: 105 },
        { number: 103 },
        { number: 104 },
        { number: 999 }
      ]
    });
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      data: {
        summary: { eligible: number; skipped: number };
        items: { number: number; status: string; reason: string | null }[];
      };
    };

    assert.equal(body.data.summary.eligible, 2);
    assert.equal(body.data.summary.skipped, 3);
    assert.equal(
      body.data.items.find((item) => item.number === 103)?.reason,
      "The current state does not allow this action."
    );
    assert.equal(
      body.data.items.find((item) => item.number === 104)?.reason,
      "Bulk actions only apply to issues, not pull requests."
    );
    assert.equal(
      body.data.items.find((item) => item.number === 999)?.reason,
      "Issue not found in this repository."
    );
  });

  it("queues eligible bulk targets and supports idempotent replay with partial skips", async () => {
    const key = uniqueId("bulk");
    const payload = {
      action: "issue.close",
      targets: [
        { number: 102 },
        { number: 105 },
        { number: 103 },
        { number: 104 },
        { number: 999 }
      ]
    };

    const first = await post(`${basePath()}/bulk`, payload, key);
    assert.equal(first.status, 202, await first.clone().text());
    const firstBody = (await first.json()) as {
      data: {
        summary: { queued: number; replayed: number; skipped: number };
        items: { number: number; status: string; actionId: string | null }[];
      };
    };
    assert.equal(firstBody.data.summary.queued, 2);
    assert.equal(firstBody.data.summary.skipped, 3);
    assert.equal(firstBody.data.summary.replayed, 0);

    const actionIds = firstBody.data.items
      .map((item) => item.actionId)
      .filter((id): id is string => id !== null);
    assert.equal(actionIds.length, 2);

    const outbox = await modules.prisma.outboxEvent.findMany({
      where: { dedupeKey: { in: actionIds.map((id) => `action:${id}`) } }
    });
    assert.equal(outbox.length, 2);

    const duplicate = await post(`${basePath()}/bulk`, payload, key);
    assert.equal(duplicate.status, 202);
    const duplicateBody = (await duplicate.json()) as {
      data: { summary: { queued: number; replayed: number; skipped: number } };
    };
    assert.equal(duplicateBody.data.summary.queued, 0);
    assert.equal(duplicateBody.data.summary.replayed, 2);
    assert.equal(duplicateBody.data.summary.skipped, 3);
  });

  it("reports a bulk request where every target is skipped without claiming success", async () => {
    const response = await post(
      `${basePath()}/bulk`,
      {
        action: "issue.close",
        targets: [{ number: 103 }, { number: 104 }, { number: 999 }]
      },
      uniqueId("bulk-none")
    );
    assert.equal(response.status, 202);
    const body = (await response.json()) as {
      data: { summary: { queued: number; replayed: number; skipped: number } };
    };
    assert.equal(body.data.summary.queued, 0);
    assert.equal(body.data.summary.replayed, 0);
    assert.equal(body.data.summary.skipped, 3);
  });

  it("does not allow undo before the action succeeds", async () => {
    const list = await get(`${basePath()}?number=101`);
    const body = (await list.json()) as { data: { items: { id: string }[] } };
    const response = await post(
      `${basePath()}/${body.data.items[0]!.id}/undo`,
      {},
      uniqueId("undo")
    );
    assert.equal(response.status, 409);
    assert.equal(
      ((await response.json()) as { code: string }).code,
      "ACTION_NOT_UNDOABLE"
    );
  });

  it("executes the action through an injected GitHub client and records success", async () => {
    const list = await get(`${basePath()}?number=101`);
    const listBody = (await list.json()) as { data: { items: { id: string }[] } };
    const actionId = listBody.data.items[0]!.id;

    let state: "open" | "closed" = "open";
    const octokit = {
      rest: {
        issues: {
          get: async () => ({ data: { state, pull_request: undefined } }),
          update: async (input: { state: "open" | "closed" }) => {
            state = input.state;
            return { data: {} };
          },
          addAssignees: async () => ({ data: {} }),
          removeAssignees: async () => ({ data: {} }),
          addLabels: async () => ({ data: [] }),
          removeLabel: async () => ({ data: [] })
        }
      }
    } as unknown as InstallationOctokit;

    const { runActionJob } = await import(
      "../../worker/src/processors/actions.processor.ts"
    );

    await runActionJob(
      {
        data: { actionId },
        attemptsMade: 0,
        opts: { attempts: 6 }
      } as never,
      {
        client: modules.prisma,
        getInstallationOctokit: async () => octokit,
        runAction: (client, input) => github.executeGitHubAction(client, input)
      }
    );

    const row = await modules.prisma.maintenanceAction.findUniqueOrThrow({
      where: { id: actionId }
    });
    assert.equal(row.status, "SUCCEEDED");
    assert.deepEqual(row.resultPayload, {
      action: "issue.close",
      noop: false,
      state: "closed"
    });
    assert.ok(row.completedAt);
    assert.equal(state, "closed");
  });

  it("lists and opens workspace action history with filters", async () => {
    const list = await get(
      `/api/v1/workspaces/${organizationId}/actions?targetNumber=101&status=succeeded`
    );
    assert.equal(list.status, 200);
    const body = (await list.json()) as {
      data: {
        items: { id: string; status: string; target: { number: number } }[];
        total: number;
        hasMore: boolean;
      };
    };
    assert.ok(body.data.total >= 1);
    assert.equal(body.data.items.every((item) => item.status === "succeeded"), true);
    assert.equal(body.data.items.every((item) => item.target.number === 101), true);

    const from = new Date(Date.now() - 86_400_000).toISOString();
    const to = new Date(Date.now() + 86_400_000).toISOString();
    const filtered = await get(
      `/api/v1/workspaces/${organizationId}/actions?actorUserId=${session.userId}&targetType=issue&createdFrom=${encodeURIComponent(from)}&createdTo=${encodeURIComponent(to)}`
    );
    assert.equal(filtered.status, 200);
    const filteredBody = (await filtered.json()) as {
      data: { total: number; items: { targetType: string }[] };
    };
    assert.ok(filteredBody.data.total >= 1);
    assert.equal(
      filteredBody.data.items.every((item) => item.targetType === "issue"),
      true
    );

    const future = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const empty = await get(
      `/api/v1/workspaces/${organizationId}/actions?createdFrom=${encodeURIComponent(future)}`
    );
    const emptyBody = (await empty.json()) as { data: { total: number } };
    assert.equal(emptyBody.data.total, 0);

    const detail = await get(
      `/api/v1/workspaces/${organizationId}/actions/${body.data.items[0]!.id}`
    );
    assert.equal(detail.status, 200);
    const detailBody = (await detail.json()) as { data: { id: string } };
    assert.equal(detailBody.data.id, body.data.items[0]!.id);
  });

  it("creates and executes a linked reversal", async () => {
    const list = await get(`${basePath()}?number=101`);
    const listBody = (await list.json()) as {
      data: { items: { id: string; undoAvailable: boolean }[] };
    };
    const original = listBody.data.items[0]!;
    assert.equal(original.undoAvailable, true);

    const undo = await post(
      `${basePath()}/${original.id}/undo`,
      {},
      uniqueId("undo")
    );
    assert.equal(undo.status, 202, await undo.clone().text());
    const undoBody = (await undo.json()) as {
      data: { id: string; action: string; undoOfActionId: string };
    };
    assert.equal(undoBody.data.action, "issue.reopen");
    assert.equal(undoBody.data.undoOfActionId, original.id);

    let state: "open" | "closed" = "closed";
    const octokit = {
      rest: {
        issues: {
          get: async () => ({ data: { state, pull_request: undefined } }),
          update: async (input: { state: "open" | "closed" }) => {
            state = input.state;
            return { data: {} };
          },
          addAssignees: async () => ({ data: {} }),
          removeAssignees: async () => ({ data: {} }),
          addLabels: async () => ({ data: [] }),
          removeLabel: async () => ({ data: [] })
        }
      }
    } as unknown as InstallationOctokit;

    const { runActionJob } = await import(
      "../../worker/src/processors/actions.processor.ts"
    );
    await runActionJob(
      {
        data: { actionId: undoBody.data.id },
        attemptsMade: 0,
        opts: { attempts: 6 }
      } as never,
      {
        client: modules.prisma,
        getInstallationOctokit: async () => octokit,
        runAction: (client, input) => github.executeGitHubAction(client, input)
      }
    );

    const reversed = await modules.prisma.maintenanceAction.findUniqueOrThrow({
      where: { id: undoBody.data.id }
    });
    assert.equal(reversed.status, "SUCCEEDED");
    assert.equal(state, "open");
  });

  it("executes an assign action through the idempotent assignee endpoint", async () => {
    await modules.prisma.issue.update({
      where: { id: issueId },
      data: { state: "OPEN", remoteUpdatedAt: new Date() }
    });

    const create = await post(
      basePath(),
      {
        action: "issue.assign",
        targetType: "issue",
        number: 101,
        login: "mira"
      },
      uniqueId("key")
    );
    assert.equal(create.status, 202, await create.clone().text());
    const createBody = (await create.json()) as { data: { id: string } };

    let assigned: string[] = [];
    const octokit = {
      rest: {
        issues: {
          get: async () => ({ data: { state: "open", pull_request: undefined } }),
          update: async () => ({ data: {} }),
          addAssignees: async (input: { assignees: string[] }) => {
            assigned = input.assignees;
            return { data: {} };
          },
          removeAssignees: async () => ({ data: {} }),
          addLabels: async () => ({ data: [] }),
          removeLabel: async () => ({ data: [] })
        }
      }
    } as unknown as InstallationOctokit;

    const { runActionJob } = await import(
      "../../worker/src/processors/actions.processor.ts"
    );
    await runActionJob(
      {
        data: { actionId: createBody.data.id },
        attemptsMade: 0,
        opts: { attempts: 6 }
      } as never,
      {
        client: modules.prisma,
        getInstallationOctokit: async () => octokit,
        runAction: (client, input) => github.executeGitHubAction(client, input)
      }
    );

    const row = await modules.prisma.maintenanceAction.findUniqueOrThrow({
      where: { id: createBody.data.id }
    });
    assert.equal(row.status, "SUCCEEDED");
    assert.deepEqual(assigned, ["mira"]);
    assert.deepEqual(row.resultPayload, {
      action: "issue.assign",
      noop: false,
      login: "mira"
    });
  });

  it("blocks new actions when the installation lacks issues:write", async () => {
    await modules.prisma.gitHubInstallation.update({
      where: { id: installationId },
      data: {
        permissions: { issues: "read" },
        permissionsUpdatedAt: new Date()
      }
    });

    const capabilities = await get(`${basePath()}/capabilities`);
    const capabilitiesBody = (await capabilities.json()) as {
      data: { actions: { available: boolean; reason: string | null }[] };
    };
    assert.equal(
      capabilitiesBody.data.actions.every((entry) => !entry.available),
      true
    );

    const response = await post(
      basePath(),
      {
        action: "issue.assign",
        targetType: "issue",
        number: 101,
        login: "mira"
      },
      uniqueId("key")
    );
    assert.equal(response.status, 409);
    const body = (await response.json()) as { code: string };
    assert.equal(body.code, "GITHUB_PERMISSION_MISSING");

    const bulk = await post(
      `${basePath()}/bulk`,
      { action: "issue.close", targets: [{ number: 102 }] },
      uniqueId("bulk-permission")
    );
    assert.equal(bulk.status, 409);
    assert.equal(
      ((await bulk.json()) as { code: string }).code,
      "GITHUB_PERMISSION_MISSING"
    );

    await modules.prisma.gitHubInstallation.update({
      where: { id: installationId },
      data: {
        permissions: { issues: "write" },
        permissionsUpdatedAt: new Date()
      }
    });
  });

  it("records an external permission failure without retrying", async () => {
    await modules.prisma.issue.update({
      where: { id: issueId },
      data: { state: "OPEN", remoteUpdatedAt: new Date() }
    });

    const create = await post(
      basePath(),
      {
        action: "issue.close",
        targetType: "issue",
        number: 101
      },
      uniqueId("key")
    );
    const createBody = (await create.json()) as { data: { id: string } };

    const { runActionJob } = await import(
      "../../worker/src/processors/actions.processor.ts"
    );
    await runActionJob(
      {
        data: { actionId: createBody.data.id },
        attemptsMade: 0,
        opts: { attempts: 6 }
      } as never,
      {
        client: modules.prisma,
        getInstallationOctokit: async () =>
          ({ rest: { issues: {} } } as unknown as InstallationOctokit),
        runAction: async () => {
          throw new github.GitHubRequestFailure({
            kind: "forbidden",
            status: 403,
            message: "Resource not accessible by integration",
            retryAfterMs: null,
            rateLimitExhausted: false,
            resetAt: null
          });
        }
      }
    );

    const row = await modules.prisma.maintenanceAction.findUniqueOrThrow({
      where: { id: createBody.data.id }
    });
    assert.equal(row.status, "FAILED");
    assert.equal(row.errorCode, "GITHUB_PERMISSION_MISSING");
  });

  it("resets a transient failure for a bounded retry, then fails on the final attempt", async () => {
    await modules.prisma.issue.update({
      where: { id: issueId },
      data: { state: "OPEN", remoteUpdatedAt: new Date() }
    });

    const create = await post(
      basePath(),
      { action: "issue.close", targetType: "issue", number: 101 },
      uniqueId("key")
    );
    const createBody = (await create.json()) as { data: { id: string } };

    const { runActionJob } = await import(
      "../../worker/src/processors/actions.processor.ts"
    );

    const transient = async () => {
      throw new github.GitHubRequestFailure({
        kind: "server_error",
        status: 500,
        message: "GitHub is temporarily unavailable",
        retryAfterMs: null,
        rateLimitExhausted: false,
        resetAt: null
      });
    };

    await assert.rejects(() =>
      runActionJob(
        {
          data: { actionId: createBody.data.id },
          attemptsMade: 0,
          opts: { attempts: 3 }
        } as never,
        {
          client: modules.prisma,
          getInstallationOctokit: async () =>
            ({ rest: { issues: {} } } as unknown as InstallationOctokit),
          runAction: transient
        }
      )
    );

    const pending = await modules.prisma.maintenanceAction.findUniqueOrThrow({
      where: { id: createBody.data.id }
    });
    assert.equal(pending.status, "PENDING");
    assert.equal(pending.errorCode, "RETRYING");

    await runActionJob(
      {
        data: { actionId: createBody.data.id },
        attemptsMade: 2,
        opts: { attempts: 3 }
      } as never,
      {
        client: modules.prisma,
        getInstallationOctokit: async () =>
          ({ rest: { issues: {} } } as unknown as InstallationOctokit),
        runAction: transient
      }
    );

    const failed = await modules.prisma.maintenanceAction.findUniqueOrThrow({
      where: { id: createBody.data.id }
    });
    assert.equal(failed.status, "FAILED");
    assert.equal(failed.errorCode, "GITHUB_OUTCOME_UNKNOWN");
  });

  it("detects a target changed after confirmation", async () => {
    await modules.prisma.issue.update({
      where: { id: issueId },
      data: { state: "OPEN", remoteUpdatedAt: new Date() }
    });

    const create = await post(
      basePath(),
      {
        action: "issue.close",
        targetType: "issue",
        number: 101
      },
      uniqueId("key")
    );
    const createBody = (await create.json()) as { data: { id: string } };

    await modules.prisma.issue.update({
      where: { id: issueId },
      data: { remoteUpdatedAt: new Date(Date.now() + 1_000) }
    });

    const { runActionJob } = await import(
      "../../worker/src/processors/actions.processor.ts"
    );
    await runActionJob(
      {
        data: { actionId: createBody.data.id },
        attemptsMade: 0,
        opts: { attempts: 6 }
      } as never,
      {
        client: modules.prisma,
        getInstallationOctokit: async () => null
      }
    );

    const row = await modules.prisma.maintenanceAction.findUniqueOrThrow({
      where: { id: createBody.data.id }
    });
    assert.equal(row.status, "FAILED");
    assert.equal(row.errorCode, "STALE_STATE");
  });

  it("enforces the per-user action rate limit", async () => {
    const keys: string[] = [];
    for (let index = 0; index < 30; index += 1) {
      const key = `rate-limit-test-${index}`;
      keys.push(key);
      await modules.prisma.maintenanceAction.create({
        data: {
          organizationId,
          repositoryId,
          actorUserId: session.userId,
          action: "ISSUE_CLOSE",
          targetType: "ISSUE",
          targetIssueId: issueId,
          targetNumber: 101,
          targetTitle: "Close me",
          targetHtmlUrl: "https://github.com/actions-org/actions-repo/issues/101",
          targetStateAtRequest: "open",
          idempotencyKey: key,
          requestPayload: {},
          status: "FAILED",
          errorCode: "SEEDED",
          errorMessage: "Rate-limit fixture",
          reversible: true,
          completedAt: new Date()
        }
      });
    }

    try {
      const response = await post(
        basePath(),
        { action: "issue.close", targetType: "issue", number: 101 },
        uniqueId("rate")
      );
      assert.equal(response.status, 429);
      assert.equal(
        ((await response.json()) as { code: string }).code,
        "RATE_LIMITED"
      );

      const bulk = await post(
        `${basePath()}/bulk`,
        { action: "issue.close", targets: [{ number: 102 }, { number: 105 }] },
        uniqueId("bulk-rate")
      );
      assert.equal(bulk.status, 429);
      assert.equal(
        ((await bulk.json()) as { code: string }).code,
        "RATE_LIMITED"
      );
    } finally {
      await modules.prisma.maintenanceAction.deleteMany({
        where: { idempotencyKey: { in: keys } }
      });
    }
  });

  it("does not let a stale worker overwrite a recovered action", async () => {
    await modules.prisma.issue.update({
      where: { id: issueId },
      data: { state: "OPEN", remoteUpdatedAt: new Date() }
    });
    const action = await modules.prisma.maintenanceAction.create({
      data: {
        organizationId,
        repositoryId,
        actorUserId: session.userId,
        action: "ISSUE_CLOSE",
        targetType: "ISSUE",
        targetIssueId: issueId,
        targetNumber: 101,
        targetTitle: "Fenced action",
        targetHtmlUrl: "https://github.com/actions-org/actions-repo/issues/101",
        targetStateAtRequest: "open",
        idempotencyKey: uniqueId("fence"),
        requestPayload: {},
        status: "RUNNING",
        startedAt: new Date(Date.now() - 300_000),
        updatedAt: new Date(Date.now() - 300_000),
        executionToken: "old-worker"
      }
    });
    await modules.prisma.maintenanceAction.update({
      where: { id: action.id },
      data: { status: "RUNNING", executionToken: "new-worker" }
    });

    const { runActionJob } = await import("../../worker/src/processors/actions.processor.ts");
    await runActionJob(
      { data: { actionId: action.id }, attemptsMade: 0, opts: { attempts: 6 } } as never,
      {
        client: modules.prisma,
        getInstallationOctokit: async () => ({}) as never,
        runAction: async () => ({ action: "issue.close", noop: false, state: "closed" })
      }
    );
    const row = await modules.prisma.maintenanceAction.findUniqueOrThrow({ where: { id: action.id } });
    assert.equal(row.status, "RUNNING");
    assert.equal(row.executionToken, "new-worker");
    assert.equal(row.resultPayload, null);
  });

  it("enforces authentication and workspace membership", async () => {
    const unauthenticated = await fetch(`${api.baseUrl}${basePath()}/capabilities`);
    assert.equal(unauthenticated.status, 401);

    const outsider = await signUp(api.baseUrl);
    try {
      const forbidden = await get(`${basePath()}/capabilities`, outsider.cookie);
      assert.equal(forbidden.status, 403);
    } finally {
      await modules.prisma.user.deleteMany({ where: { id: outsider.userId } });
    }
  });
});
