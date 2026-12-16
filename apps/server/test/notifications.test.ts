import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import {
  assertIntegrationPrerequisites,
  integrationGate,
  loadModules,
  verifiedInstallation,
  uniqueEmail,
  uniqueId,
  uniqueSlug,
  type TestModules
} from "./helpers.ts";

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

const signUp = async (baseUrl: string, name: string): Promise<Session> => {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uniqueEmail(),
      password: "SuperSecret123!",
      name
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

describeIntegration("notifications api and worker", () => {
  let modules: TestModules;
  let api: RunningApi;
  let owner: Session;
  let member: Session;
  let outsider: Session;
  let apiWorkspaceId: string;
  let workerWorkspaceId: string;
  let installationId: string;
  let repositoryId: string;
  let actionIssueId: string;
  let oldIssueId: string;

  const get = (path: string, cookie = owner.cookie) =>
    fetch(`${api.baseUrl}${path}`, { headers: { Cookie: cookie } });

  const patch = (path: string, body: unknown, cookie = owner.cookie) =>
    fetch(`${api.baseUrl}${path}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body)
    });

  const post = (path: string, cookie = owner.cookie) =>
    fetch(`${api.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: "{}"
    });

  const del = (path: string, cookie = owner.cookie) =>
    fetch(`${api.baseUrl}${path}`, {
      method: "DELETE",
      headers: { Cookie: cookie }
    });

  const createWorkspace = async (name: string): Promise<string> => {
    const response = await fetch(`${api.baseUrl}/api/v1/workspaces`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ name, slug: uniqueSlug("notify") })
    });
    assert.equal(response.status, 201, await response.clone().text());
    return ((await response.json()) as { data: { id: string } }).data.id;
  };

  const processOutbox = async (outboxEventId: string): Promise<void> => {
    const { processNotificationEventJob } = await import(
      "../../worker/src/processors/notifications.processor.ts"
    );
    await processNotificationEventJob({
      data: { outboxEventId },
      attemptsMade: 0,
      opts: { attempts: 6 }
    } as never);
  };

  const latestNotificationEvent = async (organizationId: string) =>
    modules.prisma.outboxEvent.findFirst({
      where: {
        eventType: "notification.emit",
        payload: { path: ["organizationId"], equals: organizationId }
      },
      orderBy: { createdAt: "desc" }
    });

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    api = await startApi(modules);

    owner = await signUp(api.baseUrl, "Notification Owner");
    member = await signUp(api.baseUrl, "Notification Member");
    outsider = await signUp(api.baseUrl, "Notification Outsider");

    apiWorkspaceId = await createWorkspace("Notification API");
    workerWorkspaceId = await createWorkspace("Notification Worker");

    await modules.prisma.member.create({
      data: {
        id: uniqueId("member"),
        organizationId: apiWorkspaceId,
        userId: member.userId,
        role: "member",
        createdAt: new Date()
      }
    });

    installationId = uniqueId("inst");
    await modules.prisma.gitHubInstallation.create({
      data: {
        id: installationId,
        githubInstallationId: BigInt(Date.now() * 1_000),
        organizationId: workerWorkspaceId,
        accountLogin: "notify-org",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(owner.userId),
        permissions: { issues: "write", metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });

    const repository = await modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + 1),
        installationId,
        organizationId: workerWorkspaceId,
        name: "notify-repo",
        fullName: "notify-org/notify-repo",
        ownerLogin: "notify-org",
        defaultBranch: "main",
        htmlUrl: "https://github.com/notify-org/notify-repo",
        isActive: true,
        availability: "AVAILABLE"
      }
    });
    repositoryId = repository.id;

    const actionIssue = await modules.prisma.issue.create({
      data: {
        organizationId: workerWorkspaceId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 2),
        number: 101,
        title: "Action target",
        state: "OPEN",
        htmlUrl: "https://github.com/notify-org/notify-repo/issues/101",
        remoteCreatedAt: new Date(),
        remoteUpdatedAt: new Date()
      }
    });
    actionIssueId = actionIssue.id;

    const oldIssue = await modules.prisma.issue.create({
      data: {
        organizationId: workerWorkspaceId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 3),
        number: 301,
        title: "Unassigned security-sensitive work",
        state: "OPEN",
        htmlUrl: "https://github.com/notify-org/notify-repo/issues/301",
        remoteCreatedAt: new Date(Date.now() - 40 * 86_400_000),
        remoteUpdatedAt: new Date(Date.now() - 2 * 86_400_000)
      }
    });
    oldIssueId = oldIssue.id;
  });

  after(async () => {
    await api.close();
    await modules.prisma.organization.deleteMany({
      where: { id: { in: [apiWorkspaceId, workerWorkspaceId] } }
    });
    await modules.prisma.user.deleteMany({
      where: { id: { in: [owner.userId, member.userId, outsider.userId] } }
    });
  });

  it("returns documented preference defaults and persists an override", async () => {
    const defaults = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/preferences`
    );
    assert.equal(defaults.status, 200);
    const body = (await defaults.json()) as {
      data: {
        categories: {
          category: string;
          enabled: boolean;
          isDefault: boolean;
        }[];
      };
    };

    const byCategory = new Map(
      body.data.categories.map((entry) => [entry.category, entry])
    );
    assert.equal(byCategory.get("action_completion")?.enabled, true);
    assert.equal(byCategory.get("action_completion")?.isDefault, true);
    assert.equal(byCategory.get("github_activity")?.enabled, false);
    assert.equal(byCategory.get("maintenance_attention")?.enabled, true);

    const updated = await patch(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/preferences`,
      { category: "github_activity", enabled: true }
    );
    assert.equal(updated.status, 200, await updated.clone().text());
    const updatedBody = (await updated.json()) as {
      data: { category: string; enabled: boolean; isDefault: boolean };
    };
    assert.equal(updatedBody.data.enabled, true);
    assert.equal(updatedBody.data.isDefault, false);

    // Persisted after refresh.
    const reread = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/preferences`
    );
    const rereadBody = (await reread.json()) as {
      data: { categories: { category: string; enabled: boolean }[] };
    };
    assert.equal(
      rereadBody.data.categories.find(
        (entry) => entry.category === "github_activity"
      )?.enabled,
      true
    );

    // Members default attention off; owners default it on.
    const memberPreferences = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/preferences`,
      member.cookie
    );
    const memberBody = (await memberPreferences.json()) as {
      data: { categories: { category: string; enabled: boolean }[] };
    };
    assert.equal(
      memberBody.data.categories.find(
        (entry) => entry.category === "maintenance_attention"
      )?.enabled,
      false
    );
  });

  it("lists, paginates, filters, reads, and dismisses only the caller's notifications", async () => {
    const now = Date.now();
    await modules.prisma.notification.createMany({
      data: [
        {
          organizationId: apiWorkspaceId,
          recipientUserId: owner.userId,
          category: "ACTION_COMPLETION",
          type: "action.succeeded",
          title: "Oldest action",
          body: "Oldest",
          dedupeKey: uniqueId("dedupe"),
          createdAt: new Date(now - 3_000)
        },
        {
          organizationId: apiWorkspaceId,
          recipientUserId: owner.userId,
          category: "GITHUB_ACTIVITY",
          type: "github.issue_opened",
          title: "Middle issue",
          body: "Middle",
          dedupeKey: uniqueId("dedupe"),
          createdAt: new Date(now - 2_000)
        },
        {
          organizationId: apiWorkspaceId,
          recipientUserId: owner.userId,
          category: "MAINTENANCE_ATTENTION",
          type: "attention.now",
          title: "Newest attention",
          body: "Newest",
          dedupeKey: uniqueId("dedupe"),
          createdAt: new Date(now - 1_000)
        }
      ]
    });

    const count = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/unread-count`
    );
    assert.equal(((await count.json()) as { data: { count: number } }).data.count, 3);

    const firstPage = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications?limit=2`
    );
    assert.equal(firstPage.status, 200, await firstPage.clone().text());
    const firstBody = (await firstPage.json()) as {
      data: { items: { id: string; title: string }[]; nextCursor: string | null };
    };
    assert.equal(firstBody.data.items.length, 2);
    assert.equal(firstBody.data.items[0]?.title, "Newest attention");
    assert.ok(firstBody.data.nextCursor);

    const secondPage = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications?limit=2&cursor=${encodeURIComponent(firstBody.data.nextCursor!)}`
    );
    const secondBody = (await secondPage.json()) as {
      data: { items: { id: string; title: string }[]; nextCursor: string | null };
    };
    assert.equal(secondBody.data.items.length, 1);
    assert.equal(secondBody.data.items[0]?.title, "Oldest action");
    assert.equal(secondBody.data.nextCursor, null);

    const filtered = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications?category=github_activity`
    );
    const filteredBody = (await filtered.json()) as {
      data: { items: { category: string }[] };
    };
    assert.deepEqual(
      filteredBody.data.items.map((entry) => entry.category),
      ["github_activity"]
    );

    const unread = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications?state=unread`
    );
    assert.equal(
      ((await unread.json()) as { data: { items: unknown[] } }).data.items.length,
      3
    );

    const target = firstBody.data.items[0]!;
    const read = await patch(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/${target.id}/read`,
      {}
    );
    assert.equal(read.status, 200, await read.clone().text());
    const readBody = (await read.json()) as {
      data: { read: boolean; unreadCount: number };
    };
    assert.equal(readBody.data.read, true);
    assert.equal(readBody.data.unreadCount, 2);

    // Idempotent: a second read does not reduce another user's count or change
    // the first read timestamp semantics.
    const readAgain = await patch(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/${target.id}/read`,
      {}
    );
    assert.equal(
      ((await readAgain.json()) as { data: { unreadCount: number } }).data
        .unreadCount,
      2
    );

    const memberList = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications`,
      member.cookie
    );
    assert.equal(
      ((await memberList.json()) as { data: { items: unknown[] } }).data.items.length,
      0
    );

    const memberRead = await patch(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/${target.id}/read`,
      {},
      member.cookie
    );
    assert.equal(memberRead.status, 404);

    const outsiderList = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications`,
      outsider.cookie
    );
    assert.equal(outsiderList.status, 403);

    const markAll = await post(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/read-all`
    );
    assert.equal(markAll.status, 200);
    const markAllBody = (await markAll.json()) as {
      data: { updated: number; unreadCount: number };
    };
    assert.equal(markAllBody.data.updated, 2);
    assert.equal(markAllBody.data.unreadCount, 0);

    const dismissed = await del(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications/${target.id}`
    );
    assert.equal(dismissed.status, 200, await dismissed.clone().text());

    const afterDismiss = await get(
      `/api/v1/workspaces/${apiWorkspaceId}/notifications`
    );
    const afterBody = (await afterDismiss.json()) as {
      data: { items: { id: string }[] };
    };
    assert.equal(afterBody.data.items.some((entry) => entry.id === target.id), false);
  });

  it("persists exhausted notification processing and recovers without duplicate fan-out", async () => {
    const action = await modules.prisma.maintenanceAction.create({
      data: {
        organizationId: workerWorkspaceId,
        repositoryId,
        actorUserId: owner.userId,
        action: "ISSUE_CLOSE",
        targetType: "ISSUE",
        targetIssueId: actionIssueId,
        targetNumber: 101,
        targetTitle: "Retry notification",
        targetHtmlUrl: "https://github.com/notify-org/notify-repo/issues/101",
        targetStateAtRequest: "open",
        idempotencyKey: uniqueId("idem"),
        requestPayload: {},
        status: "SUCCEEDED",
        completedAt: new Date()
      }
    });
    const event = await modules.prisma.outboxEvent.create({
      data: {
        eventType: "notification.emit",
        dedupeKey: uniqueId("retry-notification"),
        payload: { kind: "action.completed", actionId: action.id },
        status: "PUBLISHED",
        publishedAt: new Date()
      }
    });
    const { processNotificationEventJob } = await import(
      "../../worker/src/processors/notifications.processor.ts"
    );
    const job = { data: { outboxEventId: event.id }, attemptsMade: 5, opts: { attempts: 6 } } as never;
    await processNotificationEventJob(job, {
      client: modules.prisma,
      processEvent: async () => { throw new Error("temporary database outage"); }
    });
    const failed = await modules.prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    assert.equal(failed.processingError, "Notification processing exhausted its retry budget");
    assert.ok(failed.failedAt);

    const recovered = await post(`/api/v1/workspaces/${workerWorkspaceId}/operations/notifications/${event.id}/recover`);
    assert.equal(recovered.status, 202);
    await processOutbox(event.id);
    await processOutbox(event.id);
    assert.equal(await modules.prisma.notification.count({ where: { actionId: action.id } }), 1);
    const final = await modules.prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    assert.equal(final.processingError, null);
  });

  it("creates one notification for a successful action and suppresses it when disabled", async () => {
    const action = await modules.prisma.maintenanceAction.create({
      data: {
        organizationId: workerWorkspaceId,
        repositoryId,
        actorUserId: owner.userId,
        action: "ISSUE_CLOSE",
        targetType: "ISSUE",
        targetIssueId: actionIssueId,
        targetNumber: 101,
        targetTitle: "Action target",
        targetHtmlUrl: "https://github.com/notify-org/notify-repo/issues/101",
        targetStateAtRequest: "open",
        idempotencyKey: uniqueId("idem"),
        requestPayload: {},
        expectedUpdatedAt: null,
        status: "PENDING"
      }
    });

    const { runActionJob } = await import(
      "../../worker/src/processors/actions.processor.ts"
    );
    await runActionJob(
      {
        data: { actionId: action.id },
        attemptsMade: 0,
        opts: { attempts: 6 }
      } as never,
      {
        client: modules.prisma,
        getInstallationOctokit: async () => ({}) as never,
        runAction: async () =>
          ({ action: "issue.close", state: "closed", noop: false }) as never
      }
    );

    const outbox = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `notification:action:${action.id}` }
    });
    assert.equal(outbox.eventType, "notification.emit");

    await processOutbox(outbox.id);

    const notifications = await modules.prisma.notification.findMany({
      where: {
        organizationId: workerWorkspaceId,
        recipientUserId: owner.userId,
        actionId: action.id
      }
    });
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0]?.type, "action.succeeded");
    assert.equal(notifications[0]?.category, "ACTION_COMPLETION");

    // Processing the same durable event again is idempotent.
    await processOutbox(outbox.id);
    assert.equal(
      await modules.prisma.notification.count({
        where: { actionId: action.id }
      }),
      1
    );

    // Preference suppression is applied server-side.
    await modules.prisma.notificationPreference.upsert({
      where: {
        organizationId_userId_category: {
          organizationId: workerWorkspaceId,
          userId: owner.userId,
          category: "ACTION_COMPLETION"
        }
      },
      create: {
        organizationId: workerWorkspaceId,
        userId: owner.userId,
        category: "ACTION_COMPLETION",
        enabled: false
      },
      update: { enabled: false }
    });

    const suppressed = await modules.prisma.maintenanceAction.create({
      data: {
        organizationId: workerWorkspaceId,
        repositoryId,
        actorUserId: owner.userId,
        action: "ISSUE_REOPEN",
        targetType: "ISSUE",
        targetIssueId: actionIssueId,
        targetNumber: 101,
        targetTitle: "Action target",
        targetHtmlUrl: "https://github.com/notify-org/notify-repo/issues/101",
        targetStateAtRequest: "closed",
        idempotencyKey: uniqueId("idem"),
        requestPayload: {},
        expectedUpdatedAt: null,
        status: "SUCCEEDED",
        completedAt: new Date()
      }
    });

    const { scheduleActionNotification } = await import(
      "../../worker/src/notifications/events.ts"
    );
    await scheduleActionNotification(modules.prisma, suppressed.id);
    const suppressedOutbox = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `notification:action:${suppressed.id}` }
    });
    await processOutbox(suppressedOutbox.id);

    assert.equal(
      await modules.prisma.notification.count({
        where: { actionId: suppressed.id }
      }),
      0
    );

    await modules.prisma.notificationPreference.update({
      where: {
        organizationId_userId_category: {
          organizationId: workerWorkspaceId,
          userId: owner.userId,
          category: "ACTION_COMPLETION"
        }
      },
      data: { enabled: true }
    });
  });

  it("creates an accurate bulk summary and never reports partial success as success", async () => {
    const batchId = uniqueId("batch");
    const base = {
      organizationId: workerWorkspaceId,
      repositoryId,
      actorUserId: owner.userId,
      action: "ISSUE_CLOSE" as const,
      targetType: "ISSUE" as const,
      targetIssueId: actionIssueId,
      targetNumber: 101,
      targetTitle: "Action target",
      targetHtmlUrl: "https://github.com/notify-org/notify-repo/issues/101",
      targetStateAtRequest: "open",
      requestPayload: {},
      expectedUpdatedAt: null,
      batchId,
      batchRequestedCount: 4,
      batchSkippedCount: 1
    };

    const [first] = await Promise.all([
      modules.prisma.maintenanceAction.create({
        data: {
          ...base,
          idempotencyKey: uniqueId("batch-a"),
          status: "SUCCEEDED",
          completedAt: new Date()
        }
      }),
      modules.prisma.maintenanceAction.create({
        data: {
          ...base,
          idempotencyKey: uniqueId("batch-b"),
          status: "FAILED",
          errorCode: "GITHUB_ERROR",
          errorMessage: "boom",
          completedAt: new Date()
        }
      }),
      modules.prisma.maintenanceAction.create({
        data: {
          ...base,
          idempotencyKey: uniqueId("batch-c"),
          status: "SUCCEEDED",
          completedAt: new Date()
        }
      })
    ]);

    const { scheduleActionNotification } = await import(
      "../../worker/src/notifications/events.ts"
    );
    await scheduleActionNotification(modules.prisma, first.id);
    const event = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `notification:action:${first.id}` }
    });
    await processOutbox(event.id);

    const summary = await modules.prisma.notification.findFirst({
      where: {
        organizationId: workerWorkspaceId,
        recipientUserId: owner.userId,
        type: "action.bulk.summary"
      }
    });

    assert.ok(summary);
    assert.match(summary.title, /failures/i);
    assert.match(summary.body, /2 succeeded, 1 failed, 1 skipped/);
    assert.equal(
      (summary.metadata as { succeeded: number }).succeeded,
      2
    );
    assert.equal((summary.metadata as { failed: number }).failed, 1);
    assert.equal((summary.metadata as { skipped: number }).skipped, 1);

    // A second terminal batch action cannot create a second summary.
    const other = await modules.prisma.maintenanceAction.findFirstOrThrow({
      where: { batchId, status: "SUCCEEDED", id: { not: first.id } }
    });
    await scheduleActionNotification(modules.prisma, other.id);
    const otherEvent = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `notification:action:${other.id}` }
    });
    await processOutbox(otherEvent.id);

    assert.equal(
      await modules.prisma.notification.count({
        where: { organizationId: workerWorkspaceId, type: "action.bulk.summary" }
      }),
      1
    );
  });

  it("deduplicates webhook activity and excludes the mapped GitHub actor", async () => {
    const { buildGithubActivityEvent } = await import(
      "../../worker/src/notifications/github-activity.ts"
    );
    const { scheduleGithubActivityNotification } = await import(
      "../../worker/src/notifications/events.ts"
    );

    // Ensure GitHub activity is explicitly enabled for the owner.
    await modules.prisma.notificationPreference.upsert({
      where: {
        organizationId_userId_category: {
          organizationId: workerWorkspaceId,
          userId: owner.userId,
          category: "GITHUB_ACTIVITY"
        }
      },
      create: {
        organizationId: workerWorkspaceId,
        userId: owner.userId,
        category: "GITHUB_ACTIVITY",
        enabled: true
      },
      update: { enabled: true }
    });

    await modules.prisma.issue.create({
      data: {
        organizationId: workerWorkspaceId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 4),
        number: 201,
        title: "Webhook issue",
        state: "OPEN",
        htmlUrl: "https://github.com/notify-org/notify-repo/issues/201",
        remoteCreatedAt: new Date(),
        remoteUpdatedAt: new Date()
      }
    });

    const deliveryId = uniqueId("delivery");
    const activity = buildGithubActivityEvent({
      eventName: "issues",
      action: "opened",
      deliveryId,
      organizationId: workerWorkspaceId,
      repositoryId,
      payload: {
        action: "opened",
        issue: {
          number: 201,
          title: "Webhook issue",
          created_at: new Date().toISOString(),
          html_url: "https://github.com/notify-org/notify-repo/issues/201"
        },
        sender: { id: 9001, login: "github-actor" }
      }
    });

    assert.ok(activity);
    await scheduleGithubActivityNotification(modules.prisma, activity!);
    const event = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `notification:github:${deliveryId}:issue_opened` }
    });
    await processOutbox(event.id);
    await processOutbox(event.id);

    assert.equal(
      await modules.prisma.notification.count({
        where: { organizationId: workerWorkspaceId, type: "github.issue_opened" }
      }),
      1
    );

    // If the GitHub sender maps to a Backtrack user, do not notify them.
    await modules.prisma.account.create({
      data: {
        id: uniqueId("account"),
        accountId: "9001",
        providerId: "github",
        userId: owner.userId
      }
    });

    const secondDelivery = uniqueId("delivery");
    await modules.prisma.issue.create({
      data: {
        organizationId: workerWorkspaceId,
        repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + 5),
        number: 202,
        title: "Actor excluded issue",
        state: "OPEN",
        htmlUrl: "https://github.com/notify-org/notify-repo/issues/202",
        remoteCreatedAt: new Date(),
        remoteUpdatedAt: new Date()
      }
    });

    const secondActivity = buildGithubActivityEvent({
      eventName: "issues",
      action: "opened",
      deliveryId: secondDelivery,
      organizationId: workerWorkspaceId,
      repositoryId,
      payload: {
        action: "opened",
        issue: {
          number: 202,
          title: "Actor excluded issue",
          created_at: new Date().toISOString()
        },
        sender: { id: 9001, login: "github-actor" }
      }
    });

    await scheduleGithubActivityNotification(modules.prisma, secondActivity!);
    const secondEvent = await modules.prisma.outboxEvent.findUniqueOrThrow({
      where: { dedupeKey: `notification:github:${secondDelivery}:issue_opened` }
    });
    await processOutbox(secondEvent.id);

    assert.equal(
      await modules.prisma.notification.count({
        where: { organizationId: workerWorkspaceId, type: "github.issue_opened" }
      }),
      1
    );
  });

  it("notifies a high-severity attention transition once and resolves it once", async () => {
    const { scanRepositoryAttention } = await import(
      "../../worker/src/notifications/attention-scan.ts"
    );

    const first = await scanRepositoryAttention(repositoryId, modules.prisma, new Date());
    assert.equal(first.transitions, 1);

    const event = await latestNotificationEvent(workerWorkspaceId);
    assert.ok(event);
    await processOutbox(event!.id);

    const nowCount = await modules.prisma.notification.count({
      where: { organizationId: workerWorkspaceId, type: "attention.now" }
    });
    assert.equal(nowCount, 1);

    // Re-scanning an unchanged item must not notify again.
    const second = await scanRepositoryAttention(repositoryId, modules.prisma, new Date());
    assert.equal(second.transitions, 0);

    await modules.prisma.issue.update({
      where: { id: oldIssueId },
      data: {
        state: "CLOSED",
        remoteClosedAt: new Date(),
        remoteUpdatedAt: new Date()
      }
    });

    const third = await scanRepositoryAttention(repositoryId, modules.prisma, new Date());
    assert.equal(third.transitions, 1);

    const resolvedEvent = await latestNotificationEvent(workerWorkspaceId);
    assert.ok(resolvedEvent);
    await processOutbox(resolvedEvent!.id);

    assert.equal(
      await modules.prisma.notification.count({
        where: { organizationId: workerWorkspaceId, type: "attention.resolved" }
      }),
      1
    );
  });
});
