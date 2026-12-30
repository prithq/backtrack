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
} from "./helpers.js";

const describeIntegration = integrationGate({ describe, describeSkip: describe.skip });

interface Session { cookie: string; userId: string }

const signUp = async (baseUrl: string): Promise<Session> => {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: uniqueEmail(), password: "SuperSecret123!", name: "Operator" })
  });
  assert.equal(response.status, 200);
  return {
    cookie: response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; "),
    userId: ((await response.json()) as { user: { id: string } }).user.id
  };
};

describeIntegration("production reliability operations", () => {
  let modules: TestModules;
  let baseUrl: string;
  let server: Server;
  let owner: Session;
  let member: Session;
  let outsider: Session;
  let organizationId: string;
  let otherOrganizationId: string;
  let actionId: string;
  let notificationId: string;

  const request = (path: string, cookie: string, method = "GET") =>
    fetch(`${baseUrl}${path}`, { method, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: method === "POST" ? "{}" : undefined });

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    server = await new Promise<Server>((resolve) => {
      const instance = modules.app.listen(0, () => resolve(instance));
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    owner = await signUp(baseUrl);
    member = await signUp(baseUrl);
    outsider = await signUp(baseUrl);

    const workspace = await fetch(`${baseUrl}/api/v1/workspaces`, {
      method: "POST",
      headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Operations", slug: uniqueSlug("ops") })
    });
    organizationId = ((await workspace.json()) as { data: { id: string } }).data.id;
    const other = await fetch(`${baseUrl}/api/v1/workspaces`, {
      method: "POST",
      headers: { Cookie: owner.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Other", slug: uniqueSlug("other") })
    });
    otherOrganizationId = ((await other.json()) as { data: { id: string } }).data.id;
    await modules.prisma.member.create({
      data: { id: uniqueId("member"), organizationId, userId: member.userId, role: "member", createdAt: new Date() }
    });

    const installation = await modules.prisma.gitHubInstallation.create({
      data: {
        id: uniqueId("installation"), githubInstallationId: BigInt(Date.now() * 1000), organizationId,
        accountLogin: "ops", accountType: "ORGANIZATION", ...verifiedInstallation(owner.userId),
        permissions: { issues: "write" }, permissionsUpdatedAt: new Date()
      }
    });
    const repository = await modules.prisma.repository.create({
      data: {
        organizationId, installationId: installation.id, githubRepositoryId: BigInt(Date.now() * 1000 + 1),
        name: "repo", fullName: "ops/repo", ownerLogin: "ops", defaultBranch: "main",
        htmlUrl: "https://github.com/ops/repo"
      }
    });
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId, repositoryId: repository.id, githubIssueId: BigInt(Date.now() * 1000 + 2),
        number: 1, title: "Reliability", state: "OPEN", htmlUrl: "https://github.com/ops/repo/issues/1",
        remoteCreatedAt: new Date(), remoteUpdatedAt: new Date()
      }
    });
    const action = await modules.prisma.maintenanceAction.create({
      data: {
        organizationId, repositoryId: repository.id, actorUserId: owner.userId,
        action: "ISSUE_CLOSE", targetType: "ISSUE", targetIssueId: issue.id, targetNumber: 1,
        targetTitle: issue.title, targetHtmlUrl: issue.htmlUrl, targetStateAtRequest: "open",
        idempotencyKey: uniqueId("idem"), requestPayload: {}, status: "FAILED",
        errorCode: "GITHUB_OUTCOME_UNKNOWN", errorMessage: "GitHub network error", completedAt: new Date()
      }
    });
    actionId = action.id;
    const outbox = await modules.prisma.outboxEvent.create({
      data: {
        eventType: "github.action.requested", dedupeKey: `action:${action.id}`,
        payload: { actionId: action.id }, status: "PUBLISHED", publishedAt: new Date()
      }
    });
    assert.ok(outbox);
    const notification = await modules.prisma.outboxEvent.create({
      data: {
        eventType: "notification.emit", dedupeKey: uniqueId("notification"),
        payload: { kind: "action.completed", actionId: action.id }, status: "PUBLISHED",
        publishedAt: new Date(), processingError: "Database unavailable", failedAt: new Date()
      }
    });
    notificationId = notification.id;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await modules.prisma.organization.deleteMany({ where: { id: { in: [organizationId, otherOrganizationId] } } });
    await modules.prisma.outboxEvent.deleteMany({ where: { id: notificationId } });
    await modules.prisma.user.deleteMany({ where: { id: { in: [owner.userId, member.userId, outsider.userId] } } });
  });

  it("quarantines repository reads, snapshots, recovery and queued work without losing history", async () => {
    const db = modules.prisma;
    const action = await db.maintenanceAction.findUniqueOrThrow({
      where: { id: actionId }, include: { repository: true }
    });
    const { installationId } = action.repository;
    const { repositoryId } = action;
    const prefix = "/api/v1/workspaces/" + organizationId;
    const path = "repositories/" + repositoryId;
    const pending = await db.maintenanceAction.create({
      data: {
        organizationId, repositoryId, actorUserId: owner.userId, action: "ISSUE_CLOSE",
        targetType: "ISSUE", targetIssueId: action.targetIssueId, targetNumber: 1,
        targetTitle: action.targetTitle, targetHtmlUrl: action.targetHtmlUrl,
        targetStateAtRequest: "open", idempotencyKey: uniqueId("pending"), requestPayload: {}
      }
    });
    const run = await db.syncRun.create({ data: { organizationId, repositoryId, type: "INITIAL" } });
    const notice = await db.notification.create({ data: {
      organizationId, recipientUserId: owner.userId, category: "ACTION_COMPLETION",
      type: "action.failed", title: "Private snapshot", body: "Reliability",
      repositoryId, actionId, dedupeKey: uniqueId("notice")
    } });
    const { runActionJob } = await import("../../worker/src/processors/actions.processor.js");
    const { processSyncRun } = await import("../../worker/src/processors/sync.processor.js");
    const { processActionCompleted } = await import("../../worker/src/notifications/service.js");
    let attempts = 0;
    const deps = { client: db, getInstallationOctokit: async () => { attempts++; return null; } };
    const job = { data: { actionId: pending.id }, attemptsMade: 0, opts: {} } as Parameters<typeof runActionJob>[0];
    await db.gitHubInstallation.update({ where: { id: installationId }, data: { verifiedAt: null } });
    try {
      for (const route of ["repositories", "inbox", "inbox/focus", "actions", "notifications", "operations/status",
        "health", "attention", "intelligence/insights"]) {
        const response = await request(prefix + "/" + route, owner.cookie);
        assert.equal(response.status, 200, route);
        const body = await response.text();
        for (const value of [repositoryId, "ops/repo", "Reliability", actionId, "Private snapshot"]) {
          assert.equal(body.includes(value), false, route);
        }
      }
      for (const route of [path, path + "/issues", path + "/sync-runs", path + "/policy",
        path + "/health", "actions/" + actionId, "intelligence/items/" + action.targetIssueId,
        "github/installations/" + installationId + "/reconciliation"]) {
        assert.equal((await request(prefix + "/" + route, owner.cookie)).status, 404, route);
      }
      for (const route of ["operations/actions/" + actionId + "/recover",
        "operations/notifications/" + notificationId + "/recover", "notifications/" + notice.id + "/read"]) {
        assert.equal((await request(prefix + "/" + route, owner.cookie, "POST")).status, 404, route);
      }
      const management = prefix + "/github/installations";
      assert.equal((await (await request(management, member.cookie)).json()).data.length, 0);
      assert.equal((await (await request(management, owner.cookie)).json()).data[0].verified, false);
      await runActionJob(job, deps);
      await processSyncRun({ repositoryId, syncRunId: run.id, type: "INITIAL", since: new Date() }, deps);
      assert.equal(await processActionCompleted(db, { kind: "action.completed", actionId }), 0);
      assert.equal((await db.syncRun.findUniqueOrThrow({ where: { id: run.id } })).status, "PENDING");
      assert.equal((await db.maintenanceAction.findUniqueOrThrow({ where: { id: actionId } })).errorCode, "GITHUB_OUTCOME_UNKNOWN");
      await db.gitHubInstallation.update({ where: { id: installationId }, data: { verifiedAt: new Date() } });
      await runActionJob(job, deps);
      assert.equal(attempts, 0);
      assert.equal((await db.maintenanceAction.findUniqueOrThrow({ where: { id: pending.id } })).status, "PENDING");
      assert.equal((await request(prefix + "/" + path, owner.cookie)).status, 200);
    } finally {
      await db.gitHubInstallation.update({ where: { id: installationId }, data: { verifiedAt: new Date(0) } });
      await db.maintenanceAction.delete({ where: { id: pending.id } });
      await db.syncRun.delete({ where: { id: run.id } });
      await db.notification.delete({ where: { id: notice.id } });
    }
  });

  it("protects operational status by authentication, role, and tenant", async () => {
    assert.equal((await request(`/api/v1/workspaces/${organizationId}/operations/status`, "")).status, 401);
    assert.equal((await request(`/api/v1/workspaces/${organizationId}/operations/status`, member.cookie)).status, 403);
    assert.equal((await request(`/api/v1/workspaces/${organizationId}/operations/status`, outsider.cookie)).status, 403);
    const response = await request(`/api/v1/workspaces/${organizationId}/operations/status`, owner.cookie);
    assert.equal(response.status, 200, await response.clone().text());
    const body = await response.json() as { data: { actions: { failed: number }, notifications: { processingFailed: number } } };
    assert.equal(body.data.actions.failed, 1);
    assert.equal(body.data.notifications.processingFailed, 1);
  });

  it("recovers only ambiguous work and creates a fresh durable dispatch generation", async () => {
    assert.equal((await request(`/api/v1/workspaces/${organizationId}/operations/actions/${actionId}/recover`, member.cookie, "POST")).status, 403);
    assert.equal((await request(`/api/v1/workspaces/${otherOrganizationId}/operations/actions/${actionId}/recover`, owner.cookie, "POST")).status, 404);
    const response = await request(`/api/v1/workspaces/${organizationId}/operations/actions/${actionId}/recover`, owner.cookie, "POST");
    assert.equal(response.status, 202, await response.clone().text());
    const action = await modules.prisma.maintenanceAction.findUniqueOrThrow({ where: { id: actionId } });
    assert.equal(action.status, "PENDING");
    assert.equal(action.recoveryCount, 1);
    assert.equal(action.recoveredByUserId, owner.userId);
    const outbox = await modules.prisma.outboxEvent.findUniqueOrThrow({ where: { dedupeKey: `action:${actionId}` } });
    assert.equal(outbox.status, "PENDING");
    assert.ok(outbox.lockedAt);
    assert.equal(outbox.recoveredByUserId, owner.userId);
    assert.equal((await request(`/api/v1/workspaces/${organizationId}/operations/actions/${actionId}/recover`, owner.cookie, "POST")).status, 409);
  });

  it("recovers failed notification processing with operator audit metadata", async () => {
    assert.equal((await request(`/api/v1/workspaces/${otherOrganizationId}/operations/notifications/${notificationId}/recover`, owner.cookie, "POST")).status, 404);
    const response = await request(`/api/v1/workspaces/${organizationId}/operations/notifications/${notificationId}/recover`, owner.cookie, "POST");
    assert.equal(response.status, 202, await response.clone().text());
    const event = await modules.prisma.outboxEvent.findUniqueOrThrow({ where: { id: notificationId } });
    assert.equal(event.status, "PENDING");
    assert.equal(event.processingError, null);
    assert.equal(event.failedAt, null);
    assert.equal(event.recoveredByUserId, owner.userId);
    assert.ok(event.lockedAt);
  });

  it("does not recover a permanent policy failure", async () => {
    await modules.prisma.maintenanceAction.update({
      where: { id: actionId }, data: { status: "FAILED", errorCode: "STALE_STATE" }
    });
    const response = await request(`/api/v1/workspaces/${organizationId}/operations/actions/${actionId}/recover`, owner.cookie, "POST");
    assert.equal(response.status, 409);
  });

  it("returns a live database health check without operational details", async () => {
    const response = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(response.status, 200);
    const body = await response.json() as { checks: { database: string } };
    assert.equal(body.checks.database, "ok");
    assert.equal("actions" in body, false);
  });
});
