import type { FocusView } from "@backtrack/shared";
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

const describeIntegration = integrationGate({
  describe,
  describeSkip: describe.skip
});

const DAY = 86_400_000;

interface Session {
  cookie: string;
  userId: string;
}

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

const signUp = async (baseUrl: string): Promise<Session> => {
  const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: uniqueEmail(),
      password: "SuperSecret123!",
      name: "Inbox Tester"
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

type InboxBody = {
  data: {
    items: {
      id: string;
      kind: "issue" | "pull";
      number: number;
      severity: string;
      reason: { code: string };
      reasons: { code: string; severity: string }[];
      workflow: { state: string; deferUntil: string | null; dismissedReason: string | null };
    }[];
    nextCursor: string | null;
    summary: {
      totalActive: number;
      needsAttention: number;
      upNext: number;
      watch: number;
      deferred: number;
      dismissed: number;
    };
    summaryComplete: boolean;
    capabilities: Record<string, { actions: { action: string; available: boolean }[] }>;
    repositories: { id: string; fullName: string }[];
    metadata: { version: string };
    scan: { truncated: boolean };
  };
};

describeIntegration("maintenance inbox api", () => {
  let modules: TestModules;
  let api: RunningApi;
  let owner: Session;
  let member: Session;
  let outsider: Session;
  let organizationId: string;
  let outsiderOrganizationId: string;
  let repositoryA: string;
  let repositoryB: string;
  let outsiderRepository: string;
  let securityIssue: { id: string; number: number; title: string; htmlUrl: string };
  let unassignedIssue: { id: string; number: number; title: string; htmlUrl: string };
  let staleIssue: { id: string; number: number; title: string; htmlUrl: string };
  let pullReview: { id: string; number: number };
  let pullDraft: { id: string; number: number };

  const inbox = (query = "", cookie = owner.cookie) =>
    fetch(`${api.baseUrl}/api/v1/workspaces/${organizationId}/inbox${query}`, {
      headers: { Cookie: cookie }
    });

  const inboxJson = async (query = "", cookie = owner.cookie): Promise<InboxBody["data"]> => {
    const response = await inbox(query, cookie);
    assert.equal(response.status, 200, await response.clone().text());
    return ((await response.json()) as InboxBody).data;
  };

  const post = (path: string, body: unknown, cookie = owner.cookie) =>
    fetch(`${api.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body)
    });

  const json = async <T>(response: Response): Promise<T> =>
    ((await response.json()) as { data: T }).data;

  const createWorkspace = async (session: Session, prefix: string) => {
    const response = await post("/api/v1/workspaces", {
      name: prefix,
      slug: uniqueSlug(prefix)
    }, session.cookie);
    assert.equal(response.status, 201, await response.clone().text());
    return (await json<{ id: string }>(response)).id;
  };

  const createRepository = async (
    organizationIdValue: string,
    installationIdValue: string,
    name: string
  ) =>
    modules.prisma.repository.create({
      data: {
        githubRepositoryId: BigInt(Date.now() * 1_000 + Math.floor(Math.random() * 10_000)),
        installationId: installationIdValue,
        organizationId: organizationIdValue,
        name,
        fullName: `inbox-org/${name}`,
        ownerLogin: "inbox-org",
        defaultBranch: "main",
        htmlUrl: `https://github.com/inbox-org/${name}`,
        isActive: true,
        availability: "AVAILABLE"
      },
      select: { id: true }
    });

  const createIssue = async (input: {
    repositoryId: string;
    number: number;
    title: string;
    ageDays: number;
    updatedDaysAgo: number;
    state?: "OPEN" | "CLOSED";
    deletedAt?: Date;
    assigneeLogin?: string;
    securityLabel?: boolean;
  }) => {
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId: input.repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + input.number),
        number: input.number,
        title: input.title,
        state: input.state ?? "OPEN",
        deletedAt: input.deletedAt,
        htmlUrl: `https://github.com/inbox-org/repo/issues/${input.number}`,
        remoteCreatedAt: new Date(Date.now() - input.ageDays * DAY),
        remoteUpdatedAt: new Date(Date.now() - input.updatedDaysAgo * DAY)
      },
      select: { id: true, number: true, title: true, htmlUrl: true }
    });

    if (input.assigneeLogin) {
      const actor = await modules.prisma.gitHubActor.upsert({
        where: { githubId: BigInt(input.assigneeLogin.length + 9_000) },
        update: { login: input.assigneeLogin },
        create: { githubId: BigInt(input.assigneeLogin.length + 9_000), login: input.assigneeLogin }
      });
      await modules.prisma.issueAssignee.create({
        data: { issueId: issue.id, actorId: actor.id }
      });
    }

    if (input.securityLabel) {
      const label = await modules.prisma.repositoryLabel.create({
        data: {
          organizationId,
          repositoryId: input.repositoryId,
          githubLabelId: BigInt(Date.now() + input.number),
          name: "security",
          color: "d73a4a"
        }
      });
      await modules.prisma.issueLabel.create({
        data: { issueId: issue.id, labelId: label.id }
      });
    }

    return issue;
  };

  const createPull = async (input: {
    repositoryId: string;
    number: number;
    title: string;
    ageDays: number;
    draft: boolean;
  }) => {
    const issue = await modules.prisma.issue.create({
      data: {
        organizationId,
        repositoryId: input.repositoryId,
        githubIssueId: BigInt(Date.now() * 1_000 + input.number + 500_000),
        number: input.number,
        title: input.title,
        state: "OPEN",
        htmlUrl: `https://github.com/inbox-org/repo/pull/${input.number}`,
        remoteCreatedAt: new Date(Date.now() - input.ageDays * DAY),
        remoteUpdatedAt: new Date(Date.now() - DAY)
      },
      select: { id: true }
    });

    await modules.prisma.pullRequest.create({
      data: {
        issueId: issue.id,
        organizationId,
        repositoryId: input.repositoryId,
        githubPullRequestId: BigInt(Date.now() * 1_000 + input.number + 700_000),
        state: "OPEN",
        draft: input.draft,
        baseRef: "main",
        headRef: `feature-${input.number}`,
        htmlUrl: `https://github.com/inbox-org/repo/pull/${input.number}`,
        remoteCreatedAt: new Date(Date.now() - input.ageDays * DAY),
        remoteUpdatedAt: new Date(Date.now() - DAY)
      }
    });

    return { id: issue.id, number: input.number };
  };

  before(async () => {
    await assertIntegrationPrerequisites();
    modules = await loadModules();
    api = await startApi(modules);
    owner = await signUp(api.baseUrl);
    member = await signUp(api.baseUrl);
    outsider = await signUp(api.baseUrl);

    organizationId = await createWorkspace(owner, "inbox");
    outsiderOrganizationId = await createWorkspace(outsider, "outside");

    await modules.prisma.member.create({
      data: {
        id: uniqueId("member"),
        organizationId,
        userId: member.userId,
        role: "member",
        createdAt: new Date()
      }
    });

    const installation = await modules.prisma.gitHubInstallation.create({
      data: {
        id: uniqueId("inst"),
        githubInstallationId: BigInt(Date.now() * 1_000 + 11),
        organizationId,
        accountLogin: "inbox-org",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(owner.userId),
        permissions: { issues: "write", metadata: "read" },
        permissionsUpdatedAt: new Date()
      }
    });
    const outsiderInstallation = await modules.prisma.gitHubInstallation.create({
      data: {
        id: uniqueId("inst"),
        githubInstallationId: BigInt(Date.now() * 1_000 + 12),
        organizationId: outsiderOrganizationId,
        accountLogin: "outside-org",
        accountType: "ORGANIZATION",
        ...verifiedInstallation(outsider.userId)
      }
    });

    repositoryA = (await createRepository(organizationId, installation.id, "core")).id;
    repositoryB = (await createRepository(organizationId, installation.id, "docs")).id;
    outsiderRepository = (
      await createRepository(outsiderOrganizationId, outsiderInstallation.id, "private")
    ).id;

    securityIssue = await createIssue({
      repositoryId: repositoryA,
      number: 101,
      title: "Security advisory is still open",
      ageDays: 40,
      updatedDaysAgo: 4,
      securityLabel: true
    });
    unassignedIssue = await createIssue({
      repositoryId: repositoryA,
      number: 102,
      title: "Document the reconnect backoff",
      ageDays: 20,
      updatedDaysAgo: 1
    });
    staleIssue = await createIssue({
      repositoryId: repositoryA,
      number: 103,
      title: "Old provider adapter request",
      ageDays: 80,
      updatedDaysAgo: 70,
      assigneeLogin: "alice"
    });
    await createIssue({
      repositoryId: repositoryB,
      number: 104,
      title: "Typo in the upgrade guide",
      ageDays: 25,
      updatedDaysAgo: 2
    });
    await createIssue({
      repositoryId: repositoryA,
      number: 105,
      title: "Closed work must not appear",
      ageDays: 40,
      updatedDaysAgo: 1,
      state: "CLOSED"
    });
    await createIssue({
      repositoryId: repositoryA,
      number: 106,
      title: "Deleted work must not appear",
      ageDays: 40,
      updatedDaysAgo: 1,
      deletedAt: new Date()
    });
    pullReview = await createPull({
      repositoryId: repositoryA,
      number: 201,
      title: "Fix WebSocket reconnection",
      ageDays: 16,
      draft: false
    });
    await createPull({
      repositoryId: repositoryA,
      number: 202,
      title: "Add a review queue",
      ageDays: 8,
      draft: false
    });
    pullDraft = await createPull({
      repositoryId: repositoryA,
      number: 203,
      title: "Draft provider migration",
      ageDays: 31,
      draft: true
    });
  });

  after(async () => {
    await api.close();
    await modules.prisma.organization.deleteMany({
      where: { id: { in: [organizationId, outsiderOrganizationId] } }
    });
    await modules.prisma.user.deleteMany({
      where: { id: { in: [owner.userId, member.userId, outsider.userId] } }
    });
  });

  const focusUrl = () => "/api/v1/workspaces/" + organizationId + "/inbox/focus";
  const readFocus = async (cookie = owner.cookie, repositoryId?: string) =>
    json<FocusView>(
      await inbox("/focus" + (repositoryId ? "?repositoryId=" + repositoryId : ""), cookie)
    );
  const send = async (body: unknown, cookie = owner.cookie) => {
    const response = await post(focusUrl(), body, cookie);
    assert.equal(response.status, 200, await response.clone().text());
    return json<FocusView>(response);
  };

  it("care-eval/v1 separates synchronized evidence from sample intelligence and reports scan bounds", async (t) => {
    const db = modules.prisma;
    const { readCare } = await import("../src/inbox/care.js");
    const { installationId } = await db.repository.findUniqueOrThrow({ where: { id: repositoryA } });
    const { id: repositoryId } = await createRepository(organizationId, installationId, "evaluation");
    const now = new Date("2026-12-01T00:00:00Z");
    const scan = () => readCare(db, organizationId, member.userId, repositoryId, now);
    const rows = [
      [8, "Documentation correction", "Change: fix link", 14, true],
      [9, "Save fails", "Steps: Click Save. Always reproduces. Never reproduces.", 13, false],
      [1, "Missing steps", "Observed: crash", 29, true],
      [2, "Complete steps", "Observed: crash\nExpected: OK\nSteps: GET /", 30, true],
      [3, "Potential duplicate", "See #2", 13, false],
      [4, "Confirmed relation in sample only", "See #3", 14, true],
      [5, "Dismissed comparison in sample only", "See #1", 1, false],
      [6, "New author with incomplete history", "First contribution", 1, false]
    ] as const;
    const insert = (number: number, title: string, body: string, age: number) => ({
      organizationId,
      repositoryId,
      githubIssueId: BigInt(80800000 + number),
      number,
      title,
      body,
      htmlUrl: "https://example.invalid/" + number,
      remoteCreatedAt: new Date(+now - age * DAY),
      remoteUpdatedAt: now
    });
    try {
      assert.equal((await scan()).selected.length, 0);
      await db.issue.createMany({
        data: rows.map(([n, title, body, age]) => insert(n, title, body, age))
      });
      const plan = await scan();
      for (const [number, , , age, eligible] of rows) {
        const item = plan.selected.find((i) => i.number === number);
        assert.equal(!!item, eligible);
        if (!item) continue;
        assert.equal(item.ageDays, age);
        assert.equal(item.organizationId, organizationId);
        assert.equal(item.repository.id, repositoryId);
        assert.equal(item.finding, "unassigned");
        assert.deepEqual(item.reasons, ["unassigned"]);
        assert.equal(item.syncAt, null);
        assert.doesNotMatch(
          JSON.stringify(Object.keys(item)),
          /author|reputation|relationship|assessment|firstTime/i
        );
      }
      assert.deepEqual(plan.summary.bands, [0, 3, 1]);
      assert.deepEqual(
        plan.selected.map((i) => i.number),
        [2, 1, 4, 8]
      );
      const top = plan.selected[0];
      await db.inboxItemState.create({
        data: {
          organizationId,
          userId: member.userId,
          repositoryId,
          issueId: top.id,
          state: "DISMISSED",
          dismissedSeverity: "now",
          dismissedReasonCode: "unassigned"
        }
      });
      assert.equal((await scan()).summary.hidden, 1);
      await db.issue.createMany({
        data: Array.from({ length: 493 }, (_, i) => insert(i + 100, "Unassigned", "", 17))
      });
      const limited = await scan();
      assert.equal(limited.summary.truncated, true);
      assert.equal(limited.summary.partial, true);
      assert.equal(limited.selected.length, 5);
      t.diagnostic("8 eligibility cases, 4 scoped observations, 501-row truncation control");
    } finally {
      await db.repository.delete({ where: { id: repositoryId } });
    }
  });

  it("rejects foreign and opaque browser origins before workspace writes", async () => {
    const attempt = (origin: string) => fetch(api.baseUrl + focusUrl(), {
      method: "POST",
      headers: { origin, cookie: owner.cookie, "content-type": "application/json" },
      body: JSON.stringify({ action: "start", previous: null })
    });
    for (const origin of ["https://untrusted.invalid", "null"]) {
      assert.equal((await attempt(origin)).status, 403);
    }
    assert.equal((await readFocus()).session, null);
    // A trusted request still reaches normal session validation.
    const { env } = await import("@backtrack/config");
    const response = await fetch(api.baseUrl + focusUrl(), {
      method: "POST", headers: { origin: new URL(env.FRONTEND_URL).origin }
    });
    assert.equal(response.status, 401);
  });

  it("requires sign-in for focused reads and transitions and excludes removed projects", async () => {
    assert.equal((await inbox("/focus", "")).status, 401);
    assert.equal((await post(focusUrl(), { action: "start", previous: null }, "")).status, 401);
    const where = { id: repositoryB };
    const db = modules.prisma;
    const { availability } = await db.repository.findUniqueOrThrow({ where });
    await db.repository.update({ where, data: { availability: "REMOVED" } });
    try {
      const reading = await readFocus(owner.cookie, repositoryB);
      assert.equal(reading.selected, 0);
      assert.equal(reading.outstanding, 0);
      assert.equal(reading.oldest, undefined);
    } finally {
      await db.repository.update({ where, data: { availability } });
    }
  });

  it("care counts requested reviews only with synchronized evidence and preserves private scope", async () => {
    const db = modules.prisma;
    const initial = await readFocus();
    assert.equal(initial.requested, 0);
    assert.equal(initial.partial, true);
    assert.deepEqual(initial.bands, [0, 2, 3]);
    assert.equal(initial.oldest?.id, staleIssue.id);
    assert.equal(initial.selected, 5);
    assert.equal((await readFocus(owner.cookie, outsiderRepository)).outstanding, 0);
    assert.equal((await readFocus(owner.cookie, repositoryB)).outstanding, 1);
    assert.equal((await inbox("/focus", outsider.cookie)).status, 403);
    const pull = await db.pullRequest.findUniqueOrThrow({ where: { issueId: pullReview.id } });
    const actor = await db.gitHubActor.findFirstOrThrow();
    const request = await db.pullRequestRequestedReviewer.create({
      data: { pullRequestId: pull.id, actorId: actor.id }
    });
    const changed = await readFocus();
    assert.equal(changed.requested, 1);
    assert.equal(changed.oldestReview?.id, pullReview.id);
    assert.equal(changed.selected, 5);
    assert.equal(changed.outstanding, 6);
    assert.equal(await db.focusSession.count({ where: { organizationId } }), 0);
    await db.pullRequestRequestedReviewer.delete({ where: { id: request.id } });
  });

  it("serializes starts and progress, rejects foreign and future transitions and never reopens", async () => {
    const db = modules.prisma;
    const start = { action: "start", previous: null };
    const sessions = await Promise.all([send(start), send(start), send(start)]);
    const sessionId = sessions[0].session!.id;
    assert.ok(sessions.every((s) => s.session?.id === sessionId));
    assert.equal((await readFocus()).session?.current?.evidence?.id, securityIssue.id);
    assert.equal((await readFocus(member.cookie)).session, null);
    const review = { action: "review", sessionId, position: 1 };
    assert.equal((await post(focusUrl(), review, member.cookie)).status, 404);
    assert.equal((await post(focusUrl(), { ...review, position: 2 })).status, 409);
    await Promise.all([send(review), send(review)]);
    const next = (await send(review)).session!;
    assert.equal(next.done.reviewed, 1);
    assert.equal(next.remaining, 4);
    assert.equal(next.successes, 0);
    await send({ action: "skip", sessionId, position: 2 });
    assert.equal(await db.inboxItemState.count({ where: { organizationId } }), 0);
    const deferred = await send({ action: "defer", sessionId, position: 3 });
    assert.equal(deferred.session?.done.deferred, 1);
    assert.equal(await db.inboxItemState.count({ where: { organizationId, state: "DEFERRED" } }), 1);
    assert.equal((await readFocus()).hidden, 1);
    await send({ action: "review", sessionId, position: 4 });
    const completed = (await send({ action: "skip", sessionId, position: 5 })).session!;
    assert.equal(completed.status, "completed");
    assert.deepEqual((await send(review)).session, completed);
    assert.equal((await post(focusUrl(), start)).status, 409);
    assert.equal(await db.analysis.count({ where: { organizationId } }), 0);
    assert.equal(await db.maintenanceAction.count({ where: { organizationId } }), 0);
    await db.inboxItemState.deleteMany({ where: { organizationId } });
  });

  it("fences changed evidence, closure and repository loss without replacing a task", async () => {
    const db = modules.prisma;
    const { focus } = await import("../src/inbox/focus.js");
    const now = new Date();
    const session = (
      await send({ action: "start", previous: null, repositoryId: repositoryB }, member.cookie)
    ).session!;
    const { installationId } = await db.repository.findUniqueOrThrow({ where: { id: repositoryB } });
    const installation = await db.gitHubInstallation.findUniqueOrThrow({ where: { id: installationId } });
    await db.gitHubInstallation.update({ where: { id: installationId }, data: { verifiedAt: null } });
    try {
      const hidden = await readFocus(member.cookie);
      assert.equal(hidden.session?.current?.state, "unavailable");
      assert.equal(hidden.session?.current?.evidence, undefined);
      assert.equal(hidden.session?.repositoryId, null);
      const defer = { action: "defer", sessionId: session.id, position: 1 };
      assert.equal((await post(focusUrl(), defer, member.cookie)).status, 409);
    } finally {
      await db.gitHubInstallation.update({
        where: { id: installationId }, data: { verifiedAt: installation.verifiedAt }
      });
    }
    const future = await focus(
      organizationId,
      member.userId,
      undefined,
      undefined,
      () => new Date(now.getTime() + 700000)
    );
    assert.ok(future.session!.elapsed >= 690);
    assert.equal(future.session?.status, "active");
    const id = session.current!.evidence!.id;
    const where = { id };
    const original = await db.issue.findUniqueOrThrow({ where });
    const command = { sessionId: session.id, position: 1 };
    await db.issue.update({ where, data: { remoteUpdatedAt: now } });
    assert.equal((await readFocus(member.cookie)).session?.current?.state, "changed");
    assert.equal((await post(focusUrl(), { ...command, action: "review" }, member.cookie)).status, 409);
    await db.issue.update({ where, data: { state: "CLOSED" } });
    assert.equal((await readFocus(member.cookie)).session?.current?.state, "unavailable");
    await db.issue.update({
      where,
      data: { state: "OPEN", remoteUpdatedAt: original.remoteUpdatedAt }
    });
    await db.repository.update({ where: { id: repositoryB }, data: { isActive: false } });
    const inactive = await readFocus(member.cookie);
    assert.equal(inactive.session?.current?.evidence, undefined);
    assert.equal(inactive.session?.repositoryId, null);
    assert.equal((await post(focusUrl(), { ...command, action: "defer" }, member.cookie)).status, 409);
    const closed = await send({ ...command, action: "advance" }, member.cookie);
    assert.equal(closed.session?.done.unavailable, 1);
    await db.repository.update({ where: { id: repositoryB }, data: { isActive: true } });
  });

  it("returns one deterministic, explainable item per open conversation", async () => {
    const body = await inboxJson();

    assert.equal(body.metadata.version, "maintenance-inbox/v1");
    assert.equal(body.items.length, 7);
    assert.equal(new Set(body.items.map((entry) => entry.id)).size, 7);
    assert.equal(body.summary.totalActive, 7);
    assert.equal(body.summary.needsAttention, 2);
    assert.equal(body.summary.upNext, 3);
    assert.equal(body.summary.watch, 2);
    assert.equal(body.summaryComplete, true);

    assert.deepEqual(
      body.items.map((entry) => entry.number),
      [101, 201, 104, 102, 202, 103, 203]
    );

    assert.ok(
      body.items.every((entry) =>
        ["now", "soon", "watch"].includes(entry.severity)
      )
    );
    assert.ok(body.items.some((entry) => entry.id === staleIssue.id));
  });

  it("preserves every matched signal for a conversation", async () => {
    const body = await inboxJson();
    const security = body.items.find((entry) => entry.number === 101)!;

    assert.equal(security.severity, "now");
    assert.equal(security.reason.code, "security_label");
    assert.deepEqual(
      security.reasons.map((reason) => reason.code).sort(),
      ["security_label", "unassigned"]
    );
  });

  it("uses the shared issue identity for pull-request workflow items", async () => {
    const body = await inboxJson("?kind=pull");
    assert.equal(body.items.length, 3);
    assert.ok(body.items.some((entry) => entry.id === pullReview.id));
    assert.ok(body.items.some((entry) => entry.id === pullDraft.id));
  });

  it("filters by repository and priority without changing the order", async () => {
    const byRepository = await inboxJson(`?repositoryId=${repositoryB}`);
    assert.equal(byRepository.items.length, 1);
    assert.equal(byRepository.items[0]!.number, 104);

    const now = await inboxJson("?severity=now");
    assert.deepEqual(now.items.map((entry) => entry.number), [101, 201]);
  });

  it("paginates with a stable cursor and no duplicates", async () => {
    const all = await inboxJson("?limit=50");
    const collected: string[] = [];
    let cursor: string | null = null;

    for (let page = 0; page < 10; page += 1) {
      const query = `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const body = await inboxJson(query);
      collected.push(...body.items.map((entry) => entry.id));
      cursor = body.nextCursor;
      if (!cursor) break;
    }

    assert.deepEqual(collected, all.items.map((entry) => entry.id));
    assert.equal(new Set(collected).size, 7);
  });

  it("exposes server-owned capabilities without a per-repository request", async () => {
    const body = await inboxJson();
    assert.ok(body.capabilities[repositoryA]);
    assert.ok(
      body.capabilities[repositoryA]!.actions.some(
        (entry) => entry.action === "issue.close" && entry.available
      )
    );
  });

  it("defers for one member only and restores without touching GitHub", async () => {
    const deferred = await post(
      `/api/v1/workspaces/${organizationId}/inbox/items/${securityIssue.id}/defer`,
      { until: "tomorrow" }
    );
    assert.equal(deferred.status, 200, await deferred.clone().text());

    const active = await inboxJson();
    assert.ok(!active.items.some((entry) => entry.id === securityIssue.id));
    assert.equal(active.summary.deferred, 1);
    assert.equal(active.summary.totalActive, 6);

    const deferredView = await inboxJson("?state=deferred");
    const deferredItem = deferredView.items.find((entry) => entry.id === securityIssue.id)!;
    assert.equal(deferredItem.workflow.state, "deferred");
    assert.ok(deferredItem.workflow.deferUntil);

    const memberActive = await inboxJson("", member.cookie);
    assert.ok(memberActive.items.some((entry) => entry.id === securityIssue.id));

    const restored = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${organizationId}/inbox/items/${securityIssue.id}`,
      { method: "DELETE", headers: { Cookie: owner.cookie } }
    );
    assert.equal(restored.status, 200, await restored.clone().text());
    assert.ok((await inboxJson()).items.some((entry) => entry.id === securityIssue.id));
  });

  it("releases an expired deferral back into the active reading", async () => {
    await modules.prisma.inboxItemState.create({
      data: {
        organizationId,
        userId: owner.userId,
        repositoryId: repositoryA,
        issueId: unassignedIssue.id,
        state: "DEFERRED",
        deferUntil: new Date(Date.now() - DAY)
      }
    });

    const active = await inboxJson();
    assert.ok(active.items.some((entry) => entry.id === unassignedIssue.id));
    assert.equal(
      active.items.find((entry) => entry.id === unassignedIssue.id)!.workflow.state,
      "active"
    );

    await modules.prisma.inboxItemState.deleteMany({
      where: { organizationId, userId: owner.userId, issueId: unassignedIssue.id }
    });
  });

  it("dismisses privately and reconsiders when severity escalates", async () => {
    const dismissed = await post(
      `/api/v1/workspaces/${organizationId}/inbox/items/${unassignedIssue.id}/dismiss`,
      { reason: "Handled elsewhere" }
    );
    assert.equal(dismissed.status, 200, await dismissed.clone().text());

    assert.ok(!(await inboxJson()).items.some((entry) => entry.id === unassignedIssue.id));
    const dismissedView = await inboxJson("?state=dismissed");
    const dismissedItem = dismissedView.items.find((entry) => entry.id === unassignedIssue.id)!;
    assert.equal(dismissedItem.workflow.state, "dismissed");
    assert.equal(dismissedItem.workflow.dismissedReason, "Handled elsewhere");
    assert.ok((await inboxJson("", member.cookie)).items.some(
      (entry) => entry.id === unassignedIssue.id
    ));

    await modules.prisma.issue.update({
      where: { id: unassignedIssue.id },
      data: { remoteCreatedAt: new Date(Date.now() - 40 * DAY) }
    });

    const reconsidered = await inboxJson();
    assert.ok(reconsidered.items.some((entry) => entry.id === unassignedIssue.id));
    assert.ok(!(await inboxJson("?state=dismissed")).items.some(
      (entry) => entry.id === unassignedIssue.id
    ));
  });

  it("enforces workspace and repository authorization", async () => {
    const outsiderRead = await inbox("", outsider.cookie);
    assert.equal(outsiderRead.status, 403);

    const foreignRepository = await inbox(`?repositoryId=${outsiderRepository}`);
    assert.equal(foreignRepository.status, 400);

    const foreignDefer = await post(
      `/api/v1/workspaces/${organizationId}/inbox/items/${securityIssue.id}/defer`,
      { until: "tomorrow" },
      outsider.cookie
    );
    assert.equal(foreignDefer.status, 403);
  });

  it("derives session progress from persisted actions and decisions", async () => {
    const since = new Date(Date.now() - 5 * 60_000).toISOString();

    await modules.prisma.inboxItemState.upsert({
      where: {
        organizationId_userId_issueId: {
          organizationId,
          userId: owner.userId,
          issueId: unassignedIssue.id
        }
      },
      create: {
        organizationId,
        userId: owner.userId,
        repositoryId: repositoryA,
        issueId: unassignedIssue.id,
        state: "DISMISSED",
        dismissedReason: "Handled elsewhere",
        dismissedSeverity: "now",
        dismissedReasonCode: "unassigned"
      },
      update: {
        state: "DISMISSED",
        deferUntil: null,
        dismissedReason: "Handled elsewhere",
        dismissedSeverity: "now",
        dismissedReasonCode: "unassigned"
      }
    });

    const baseAction = {
      organizationId,
      repositoryId: repositoryA,
      actorUserId: owner.userId,
      action: "ISSUE_CLOSE" as const,
      targetType: "ISSUE" as const,
      targetIssueId: securityIssue.id,
      targetNumber: securityIssue.number,
      targetTitle: securityIssue.title,
      targetHtmlUrl: securityIssue.htmlUrl,
      targetStateAtRequest: "open",
      requestPayload: {},
      reversible: true
    };

    await modules.prisma.maintenanceAction.create({
      data: {
        ...baseAction,
        idempotencyKey: uniqueId("session-ok"),
        status: "SUCCEEDED",
        startedAt: new Date(),
        completedAt: new Date()
      }
    });
    await modules.prisma.maintenanceAction.create({
      data: {
        ...baseAction,
        idempotencyKey: uniqueId("session-fail"),
        status: "FAILED",
        completedAt: new Date()
      }
    });
    await modules.prisma.maintenanceAction.create({
      data: {
        ...baseAction,
        idempotencyKey: uniqueId("session-pending"),
        status: "PENDING"
      }
    });

    const response = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${organizationId}/inbox/session?since=${encodeURIComponent(since)}`,
      { headers: { Cookie: owner.cookie } }
    );
    assert.equal(response.status, 200, await response.clone().text());
    const summary = await json<{
      itemsReviewed: number;
      actionsCompleted: number;
      actionsPending: number;
      actionsFailed: number;
      itemsDismissed: number;
    }>(response);

    assert.equal(summary.actionsCompleted, 1);
    assert.equal(summary.actionsFailed, 1);
    assert.equal(summary.actionsPending, 1);
    assert.equal(summary.itemsDismissed, 1);
    assert.ok(summary.itemsReviewed >= 2);

    const future = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${organizationId}/inbox/session?since=${encodeURIComponent(
        new Date(Date.now() + DAY).toISOString()
      )}`,
      { headers: { Cookie: owner.cookie } }
    );
    assert.equal(future.status, 400);

    const stale = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${organizationId}/inbox/session?since=${encodeURIComponent(
        new Date(Date.now() - 3 * DAY).toISOString()
      )}`,
      { headers: { Cookie: owner.cookie } }
    );
    assert.equal(stale.status, 400);
  });

  it("keeps action authorization, idempotency, and completion accounting accurate", async () => {
    const path = `/api/v1/workspaces/${organizationId}/repositories/${repositoryA}/actions`;
    const key = uniqueId("inbox-action");
    const requestBody = {
      action: "issue.close",
      targetType: "issue",
      number: unassignedIssue.number
    };

    const first = await fetch(`${api.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: owner.cookie,
        "Idempotency-Key": key
      },
      body: JSON.stringify(requestBody)
    });
    assert.equal(first.status, 202, await first.clone().text());
    const created = await json<{ id: string; status: string }>(first);
    assert.equal(created.status, "pending");

    const replay = await fetch(`${api.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: owner.cookie,
        "Idempotency-Key": key
      },
      body: JSON.stringify(requestBody)
    });
    assert.equal(replay.status, 200, await replay.clone().text());
    const replayed = (await replay.json()) as {
      data: { id: string };
      meta: { replayed: boolean };
    };
    assert.equal(replayed.meta.replayed, true);
    assert.equal(replayed.data.id, created.id);
    assert.equal(
      await modules.prisma.maintenanceAction.count({
        where: { organizationId, idempotencyKey: key }
      }),
      1
    );

    const outsiderAction = await fetch(`${api.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: outsider.cookie,
        "Idempotency-Key": uniqueId("outside-action")
      },
      body: JSON.stringify(requestBody)
    });
    assert.equal(outsiderAction.status, 403);

    await modules.prisma.maintenanceAction.update({
      where: { id: created.id },
      data: { status: "SUCCEEDED", startedAt: new Date(), completedAt: new Date() }
    });

    const since = new Date(Date.now() - 5 * 60_000).toISOString();
    const summaryResponse = await fetch(
      `${api.baseUrl}/api/v1/workspaces/${organizationId}/inbox/session?since=${encodeURIComponent(since)}`,
      { headers: { Cookie: owner.cookie } }
    );
    const summary = await json<{ actionsCompleted: number; actionsPending: number }>(
      summaryResponse
    );
    assert.ok(summary.actionsCompleted >= 2);
    assert.equal(summary.actionsPending, 1);
  });
  it("shows uncertain actions and counts only personally confirmed successes during the session", async () => {
    const db = modules.prisma;
    const plan = await readFocus(member.cookie);
    const active = (
      await send({ action: "start", repositoryId: repositoryA, previous: plan.previous }, member.cookie)
    ).session!;
    const item = active.current!.evidence!;
    const action = await db.maintenanceAction.create({
      data: {
        organizationId,
        repositoryId: repositoryA,
        actorUserId: member.userId,
        action: "ISSUE_CLOSE",
        targetType: "ISSUE",
        targetIssueId: item.id,
        targetNumber: item.number,
        targetTitle: item.title,
        targetHtmlUrl: securityIssue.htmlUrl,
        targetStateAtRequest: "open",
        requestPayload: {},
        idempotencyKey: uniqueId("focus")
      }
    });
    const status = async () => (await readFocus(member.cookie)).session!.current!.action;
    assert.equal(await status(), "pending");
    const where = { id: action.id };
    await db.maintenanceAction.update({
      where,
      data: { status: "FAILED", errorCode: "GITHUB_OUTCOME_UNKNOWN" }
    });
    assert.equal(await status(), "uncertain");
    await db.maintenanceAction.update({ where, data: { errorCode: "PERMISSION_DENIED" } });
    assert.equal(await status(), "failed");
    await db.maintenanceAction.update({
      where,
      data: { status: "SUCCEEDED", errorCode: null, completedAt: new Date() }
    });
    assert.equal(await status(), "succeeded");
    const finished = await send({ sessionId: active.id, position: 1, action: "finish" }, member.cookie);
    assert.equal(finished.session?.status, "finished");
    assert.equal(finished.session?.successes, 1);
    assert.equal(finished.session?.done.reviewed, 0);
  });

  it("keeps history without disclosing removed repositories and permits abandonment", async () => {
    const db = modules.prisma;
    const active = (
      await send(
        {
          action: "start",
          previous: (await readFocus(member.cookie)).previous,
          repositoryId: repositoryB
        },
        member.cookie
      )
    ).session!;
    assert.ok(active.current?.evidence);
    await db.repository.delete({ where: { id: repositoryB } });
    const view = await readFocus(member.cookie);
    assert.deepEqual(view.session?.current, { position: 1, state: "unavailable" });
    const result = await send({ sessionId: active.id, position: 1, action: "abandon" }, member.cookie);
    assert.equal(result.session?.status, "abandoned");
    assert.equal(result.session?.remaining, 1);
    assert.equal(await db.focusSession.count({ where: { organizationId, userId: member.userId } }), 3);
  });
});
