import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, afterEach, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { catalog, type ChangeAI } from "@backtrack/shared";
import {
  assertIntegrationPrerequisites, createFixture, destroyFixture, integrationGate,
  loadModules, uniqueEmail, uniqueId, type Fixture
} from "./helpers.js";

const integration = integrationGate({ describe, describeSkip: describe.skip });
integration("workspace intelligence", () => {
  let fixture: Fixture;
  let db: typeof import("@backtrack/database");
  let worker: typeof import("../../worker/src/analysis.ts");
  let env: typeof import("@backtrack/config").env;
  let server: Server, base: string;
  let session: { cookie: string; id: string };
  const secret = "synthetic-fixture-only";
  const setting = (revision = 0): ChangeAI => ({
    mode: "byok", consent: true, requests: 2, tokens: 20000, revision,
    capabilities: { decide: { provider: "jev", model: "jev-1.16.0", credential: "decide" } },
    keys: { decide: { provider: "jev", secret } }
  });
  const http = (input?: unknown, id = fixture.organizationId, cookie = session.cookie) =>
    fetch(base + "/api/v1/workspaces/" + id + "/ai", {
      method: input ? "PUT" : "GET", headers: { cookie, "Content-Type": "application/json" },
      body: input ? JSON.stringify(input) : undefined
    });
  const save = (input: ChangeAI) => db.prisma.$transaction(tx => db.saveAI(tx, fixture.organizationId, input));
  const row = () => db.prisma.workspaceAI.findUniqueOrThrow({ where: { organizationId: fixture.organizationId } });
  const run = (analysisId: string) => worker.processAnalysis({ analysisId, attempt: 1 });

  before(async () => {
    await assertIntegrationPrerequisites();
    const { app } = await loadModules();
    db = await import("@backtrack/database");
    worker = await import("../../worker/src/analysis.ts");
    env = (await import("@backtrack/config")).env;
    server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const res = await fetch(base + "/api/auth/sign-up/email", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: uniqueEmail(), password: "Synthetic-password-2026", name: "Tester" })
    });
    session = { cookie: res.headers.getSetCookie().map(h => h.split(";")[0]).join("; "),
      id: (await res.json()).user.id };
  });
  beforeEach(async () => {
    const { aiSchema } = await import("@backtrack/config");
    Object.assign(env, aiSchema.parse({ AI_PROVIDER: "workspace",
      AI_ENCRYPTION_KEY: randomBytes(32).toString("base64") }));
    fixture = await createFixture(db.prisma);
    await db.prisma.member.create({ data: { id: uniqueId("member"), userId: session.id,
      organizationId: fixture.organizationId, createdAt: new Date(), role: "member,admin" } });
  });
  afterEach(async () => {
    const where = { organizationId: fixture.organizationId };
    const jobs = await db.prisma.analysis.findMany({ where });
    await db.prisma.outboxEvent.deleteMany({ where: { OR: jobs.map(j => ({
      dedupeKey: { startsWith: "analysis-" + j.id + "-" }
    })) } });
    await db.prisma.analysisUsage.deleteMany({ where });
    await destroyFixture(db.prisma, fixture);
  });
  after(async () => {
    server.close();
    await db.prisma.user.delete({ where: { id: session.id } });
    await db.prisma.$disconnect();
  });

  it("requires membership for reads and admin or owner for writes", async () => {
    assert.equal((await http(undefined, fixture.organizationId, "")).status, 401);
    assert.equal((await http(undefined, "other")).status, 403);
    assert.equal((await http(setting(), "other")).status, 403);
    assert.equal((await (await http()).json()).data.mode, "disabled");
    await db.prisma.member.updateMany({ where: { userId: session.id }, data: { role: "member" } });
    assert.equal((await http()).status, 200);
    assert.equal((await http(setting())).status, 403);
  });

  it("restricts fixture admission to admins and fences pending work on consent withdrawal", async () => {
    const path = base + "/api/v1/workspaces/" + fixture.organizationId +
      "/repositories/" + fixture.repositoryId + "/relationships";
    const call = (body?: object, origin = env.CORS_ORIGIN) => fetch(path, {
      method: body ? "POST" : "GET", headers: { cookie: session.cookie, origin, "Content-Type": "application/json" },
      body: body && JSON.stringify(body)
    });
    const analyze = { action: "analyze" };
    assert.equal((await fetch(path)).status, 401);
    assert.equal((await call(analyze, "https://example.invalid")).status, 403);
    assert.equal((await call({ ...analyze, text: "ignored" })).status, 400);
    assert.equal((await (await call()).json()).data.state, "embeddings");
    env.AI_PROVIDER = "fake";
    assert.equal((await (await call()).json()).data.state, "idle");
    const where = { organizationId: fixture.organizationId };
    assert.equal(await db.prisma.analysis.count({ where }), 0);
    await db.prisma.member.updateMany({ where: { userId: session.id }, data: { role: "member" } });
    assert.equal((await call(analyze)).status, 403);
    assert.equal((await (await call()).json()).data.canReview, false);
    await db.prisma.member.updateMany({ where: { userId: session.id }, data: { role: "admin" } });
    assert.equal((await (await call(analyze)).json()).data.state, "pending");
    const jobs = await db.prisma.analysis.findMany({ where });
    assert.equal(jobs.length, 7);
    await save({ ...setting(), mode: "disabled", consent: false, capabilities: {}, keys: {} });
    assert.equal((await call(analyze)).status, 409);
    assert.equal((await (await call()).json()).data.state, "disabled");
    await run(jobs[0].id);
    assert.equal(await db.prisma.analysisUsage.count({ where }), 0);
    assert.equal(await db.prisma.analysis.count({ where: { ...where, status: "STALE" } }), 7);
  });

  it("keeps budget inspection read-only and admits only the requested operation", async () => {
    await assertIntegrationPrerequisites({ requireRedis: true });
    const { Queue } = await import("bullmq");
    const { QUEUE_NAMES, bullConnection } = await import("@backtrack/queue");
    const queue = new Queue(QUEUE_NAMES.analysis, { connection: bullConnection() });
    const where = { organizationId: fixture.organizationId, repositoryId: fixture.repositoryId };
    const path = base + "/api/v1/workspaces/" + where.organizationId + "/repositories/" + where.repositoryId + "/relationships";
    const request = async (action: "budget" | "analyze" | "classify") => {
      const inspect = action === "budget";
      const response = await fetch(path + (inspect ? "?budget=1" : ""), {
        method: inspect ? "GET" : "POST", headers: { cookie: session.cookie, "Content-Type": "application/json" },
        body: inspect ? undefined : JSON.stringify({ action })
      });
      assert.equal(response.status, 200);
      return (await response.json()).data;
    };
    const snapshot = async () => ({
      rows: await db.prisma.analysis.findMany({ where, select: { id: true, status: true, attempts: true, dedupeKey: true },
        orderBy: { id: "asc" } }),
      outbox: await db.prisma.outboxEvent.count(), queue: await queue.getJobCounts(),
      usage: await db.prisma.analysisUsage.count({ where })
    });
    const inspect = async (available: boolean) => {
      const before = await snapshot();
      for (let i = 0; i < 2; i++) {
        const { budget } = await request("budget");
        assert.equal(budget.requests, before.usage);
        assert.equal(budget.decisionAvailable, available);
      }
      assert.deepEqual(await snapshot(), before);
    };
    try {
      env.AI_PROVIDER = "fake";
      env.AI_DAILY_REQUESTS = 3;
      await request("classify");
      assert.equal(await db.prisma.analysis.count({ where }), 0);
      await request("analyze");
      const rows = await db.prisma.analysis.findMany({ where, orderBy: { source: "asc" } });
      for (const row of rows.slice(0, 2)) await run(row.id);
      await inspect(true);
      for (const row of rows.slice(2)) await run(row.id);
      const exhausted = await request("budget");
      assert.equal(exhausted.state, "budget");
      assert.equal(exhausted.pairs.length, 3);
      await inspect(false);
      env.AI_DAILY_REQUESTS = 20;
      await inspect(true);
      await request("analyze");
      assert.equal(await db.prisma.analysis.count({ where: { ...where, operation: "decide" } }), 0);
      await db.prisma.analysis.updateMany({ where: { ...where, failure: "budget" }, data: { completedAt: new Date(0) } });
      await inspect(true);
      await request("classify");
      assert.equal(await db.prisma.analysis.count({ where: { ...where, operation: "embed" } }), 7);
      const decisions = await db.prisma.analysis.findMany({ where: { ...where, operation: "decide" } });
      assert.equal(decisions.length, 3);
      for (const row of decisions) await run(row.id);
      assert.equal((await request("budget")).pairs[0].outcome, "duplicate");
      await inspect(true);
    } finally {
      await queue.close();
    }
  });

  async function refuseClassifications() {
    const { maintenance } = await import("../src/intelligence/semantic.js");
    env.AI_PROVIDER = "fake";
    const scope = { organizationId: fixture.organizationId, repositoryId: fixture.repositoryId };
    const where = { ...scope, operation: "decide" };
    await maintenance(scope, "analyze");
    for (const job of await db.prisma.analysis.findMany({ where: scope })) await run(job.id);
    await maintenance(scope, "classify");
    const original = await db.prisma.analysis.findMany({ where });
    assert.equal(original.length, 11);
    env.SEMANTIC_DECISIONS = "off";
    for (const job of original) await run(job.id);
    assert.equal(await db.prisma.analysis.count({ where: { ...where, status: "FAILED",
      failure: "configuration", attempts: 0 } }), 11);
    assert.equal(await db.prisma.analysisUsage.count({ where }), 0);
    const classify = () => maintenance(scope, "classify");
    assert.equal((await classify()).decisions, false);
    assert.equal(await db.prisma.analysis.count({ where }), 11);
    env.SEMANTIC_DECISIONS = "on";
    return { scope, where, original, classify, maintenance };
  }

  it("readmits restored classifications once, preserves refusals and ignores late deliveries", async () => {
    const { scope, where, original, classify, maintenance } = await refuseClassifications();
    assert.equal((await maintenance(scope)).retryDecision, true);
    await maintenance(scope, "budget");
    await maintenance(scope, "analyze");
    assert.equal(await db.prisma.analysis.count({ where }), 11);
    const [one, two] = await Promise.all([classify(), classify()]);
    assert.equal(one.decisionPending && two.decisionPending, true);
    await classify();
    const pending = await db.prisma.analysis.findMany({ where: { ...where, status: "PENDING" } });
    assert.equal(pending.length, 11);
    assert.equal(await db.prisma.outboxEvent.count({ where: {
      dedupeKey: { in: pending.map(r => "analysis-" + r.id + "-1") }
    } }), 11);
    for (const job of original) await run(job.id);
    assert.equal(await db.prisma.analysisUsage.count({ where }), 0);
    for (const job of pending) await Promise.all([run(job.id), run(job.id)]);
    const done = await classify();
    assert.equal(done.state, "ready");
    assert.equal(done.pairs?.[0].outcome, "duplicate");
    assert.equal(done.retryDecision, false);
    assert.equal(await db.prisma.analysis.count({ where: { ...where, status: "FAILED", attempts: 0 } }), 11);
    assert.equal(await db.prisma.analysis.count({ where: { ...where, status: "SUCCEEDED" } }), 11);
    assert.equal(await db.prisma.analysisUsage.count({ where: scope }), 18);
    assert.equal(await db.prisma.analysis.count({ where: scope }), 29);
  });

  it("requires current identities and no execution or reservation evidence for recovery", async () => {
    const { scope, where, original, classify } = await refuseClassifications();
    env.AI_EMBEDDING_REVISION = "incompatible";
    assert.equal((await classify()).covered, 0);
    env.AI_EMBEDDING_REVISION = "v1";
    await db.prisma.repository.update({ where: { id: scope.repositoryId }, data: { isActive: false } });
    assert.equal((await classify()).state, "unavailable");
    await db.prisma.repository.update({ where: { id: scope.repositoryId }, data: { isActive: true } });
    assert.equal(await db.prisma.analysis.count({ where }), 11);

    // Even a zero attempt count must not override an older ledger entry.
    for (const [i, outcome] of ["reserved", "unknown", "success"].entries()) {
      await db.prisma.analysisUsage.create({ data: { ...where, analysisId: original[i].id, attempt: 1,
        provider: "fake", model: original[i].model, chargedTokens: 15, createdAt: new Date(0), outcome } });
    }
    const changes = [{ attempts: 1 }, { failure: "unknown" }, { revision: 99 }, { fingerprint: "old" },
      { status: "CANCELLED" as const }, { status: "STALE" as const }, { model: "other" }];
    for (const [i, data] of changes.entries()) {
      await db.prisma.analysis.update({ where: { id: original[i + 3].id }, data });
    }
    await classify();
    const pending = await db.prisma.analysis.findMany({ where: { ...where, status: "PENDING" } });
    assert.deepEqual(pending.map(job => job.dedupeKey), [original[10].dedupeKey]);
    assert.equal(await db.prisma.analysisUsage.count({ where }), 3);
    assert.equal(await db.prisma.analysis.count({ where }), 12);
  });

  it("does not recover refused work after consent is withdrawn", async () => {
    const { where, classify } = await refuseClassifications();
    await save({ ...setting(), mode: "disabled", consent: false, capabilities: {}, keys: {} });
    assert.equal((await classify()).state, "disabled");
    assert.equal(await db.prisma.analysis.count({ where }), 11);
    assert.equal(await db.prisma.analysisUsage.count({ where }), 0);
  });

  it("prevents plaintext, concurrent overwrites and cross-workspace reuse", async () => {
    const results = await Promise.all([http(setting()), http(setting())]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    for (const response of [...results, await http()]) {
      const text = await response.text();
      assert.ok(!text.includes(secret) && !text.includes("sealed"));
    }
    const stored = await row();
    assert.ok(!JSON.stringify(stored).includes(secret));
    const other = await createFixture(db.prisma);
    try {
      await db.prisma.workspaceAI.create({ data: { ...stored, organizationId: other.organizationId } });
      assert.equal(await db.resolveAI(db.prisma, other.organizationId, "decide"), undefined);
    } finally { await destroyFixture(db.prisma, other); }
    const replacement = setting(1);
    replacement.keys.decide!.secret = "replacement";
    assert.equal((await http(replacement)).status, 200);
    assert.notDeepEqual((await row()).vault, stored.vault);
    assert.equal((await db.resolveAI(db.prisma, fixture.organizationId, "decide"))?.key, "replacement");
    await save({ ...setting(2), capabilities: {}, keys: { decide: null }, mode: "disabled", consent: false });
    assert.deepEqual((await row()).vault, {});
    await assert.rejects(worker.requestSynthetic(fixture, 1, "decide"));
  });

  it("fails closed without encryption, consent or valid provider capabilities", async () => {
    for (const invalid of [{ consent: false }, { tokens: 100000 }, { keys: {} },
      { capabilities: { embed: setting().capabilities.decide } }, { mode: "managed" },
      { keys: { decide: { provider: "jev", secret: "bad secret" } } }]) {
      assert.equal((await http({ ...setting(), ...invalid })).status, 400);
    }
    env.AI_ENCRYPTION_KEY = undefined;
    assert.equal((await http(setting())).status, 400);
    env.AI_PROVIDER = "disabled";
    assert.equal((await http(setting())).status, 400);
  });

  it("reuses completed embeddings independently of execution settings only while authorized", async () => {
    const embed = { provider: "openai", model: catalog.openai.embed!, credential: "embed" } as const;
    const input: ChangeAI = { ...setting(), capabilities: { embed },
      keys: { embed: { provider: "openai", secret } } };
    const request = () => worker.requestSynthetic(fixture, 1, "embed");
    const read = () => worker.readSynthetic(fixture, 1, "embed");
    await save(input);
    const [first, concurrent] = await Promise.all([request(), request()]);
    assert.equal(concurrent.id, first.id);
    // Seed a successful result without invoking the hosted transport.
    await db.prisma.analysis.update({ where: { id: first.id }, data: {
      status: "SUCCEEDED", embedding: Array(768).fill(0.125), completedAt: new Date()
    } });
    await save({ ...setting(1), requests: 1, capabilities: {
      ...setting().capabilities, embed, generate: { ...embed, model: "gpt-4o-mini" }
    } });
    assert.equal((await read())?.configurationRevision, 1);
    assert.equal((await request()).id, first.id);
    assert.equal(await db.prisma.analysis.count({ where: { organizationId: fixture.organizationId } }), 1);
    const revision = env.AI_EMBEDDING_REVISION;
    try {
      env.AI_EMBEDDING_REVISION = "v2";
      assert.equal(await read(), null);
      assert.notEqual((await request()).id, first.id);
    } finally {
      env.AI_EMBEDDING_REVISION = revision;
    }
    assert.equal((await read())?.id, first.id);
    await save({ ...setting(2), mode: "disabled", consent: false, capabilities: {}, keys: { embed: null } });
    assert.equal(await read(), null);
    await assert.rejects(request(), /unavailable/);
    assert.equal(await db.prisma.analysisUsage.count({ where: { organizationId: fixture.organizationId } }), 0);
  });

  it("reuses a key only within its provider and versions compatible embeddings", async () => {
    const selection = { provider: "openai", model: "gpt-4o-mini", credential: "generate" } as const;
    const input: ChangeAI = { ...setting(), capabilities: { generate: selection, decide: selection,
      embed: { ...selection, model: catalog.openai.embed! } }, keys: { generate: { provider: "openai", secret } } };
    await save(input);
    const first = await worker.requestSynthetic(fixture, 1, "embed");
    const other = await worker.requestSynthetic(fixture, 1, "generate");
    assert.equal(other.embeddingSpace, null);
    assert.equal((await worker.requestSynthetic(fixture, 1, "decide")).provider, "openai");
    input.capabilities.embed!.model = "text-embedding-3-large";
    await save({ ...input, revision: 1, keys: {} });
    const second = await worker.requestSynthetic(fixture, 1, "embed");
    assert.notEqual(first.embeddingSpace, second.embeddingSpace);
    await run(first.id);
    assert.equal((await db.prisma.analysis.findUniqueOrThrow({ where: { id: first.id } })).status, "STALE");
    env.AI_PROVIDER = "disabled";
    await run(second.id);
    assert.equal(await db.prisma.analysisUsage.count({ where: { analysisId: second.id } }), 0);
  });

  it("requires explicit managed provisioning and enforces workspace ceilings", async t => {
    const managed: ChangeAI = { ...setting(), mode: "managed", keys: {}, requests: 1,
      capabilities: { decide: { provider: "jev", model: "jev-1.16.0", credential: null } } };
    await assert.rejects(save(managed));
    env.AI_MANAGED_DECIDE = "jev:jev-1.16.0";
    env.AI_JEV_API_KEY = "synthetic-managed";
    await assert.rejects(save({ ...setting(), keys: {} }));
    await save(managed);
    await assert.rejects(worker.requestSynthetic(fixture, 1, "generate"));
    const mock = t.mock.method(globalThis, "fetch", async () => Response.json({
      model: "jev-1.16.0", answers: { q0: { type: "noul", noul: 0.31 } },
      usage: { input_tokens: 30, output_tokens: 5 }
    }));
    const a = await worker.requestSynthetic(fixture, 1, "decide");
    await run(a.id);
    const result = await worker.readSynthetic(fixture, 1, "decide");
    assert.equal(result?.decision.answers[0].probabilityYes, 0.31);
    assert.equal(result?.decision.sources[0].revision, "1");
    assert.equal(result?.configurationRevision, 1);
    assert.equal((await db.readAI(fixture.organizationId)).usage.measured, 35);
    const b = await worker.requestSynthetic(fixture, 2, "decide");
    await run(b.id);
    assert.equal(mock.mock.callCount(), 1);
    assert.equal((await db.prisma.analysis.findUniqueOrThrow({ where: { id: b.id } })).failure, "budget");
  });

  it("keeps managed revisions and reported identities separate from requested aliases", async t => {
    env.AI_MANAGED_DECIDE = "jev:jev-latest";
    env.AI_JEV_API_KEY = "synthetic-managed";
    await save({ ...setting(), mode: "managed", keys: {},
      capabilities: { decide: { provider: "jev", model: "jev-latest", credential: null } } });
    t.mock.method(globalThis, "fetch", async () => Response.json({
      model: "jev-1.16.0", answers: { q0: { type: "noul", noul: 0.4 } },
      usage: { input_tokens: 12, output_tokens: 1 }
    }));
    const a = await worker.requestSynthetic(fixture, 1, "decide");
    await run(a.id);
    env.AI_MANAGED_REVISION = 2;
    assert.equal(await worker.readSynthetic(fixture, 1, "decide"), null);
    const b = await worker.requestSynthetic(fixture, 1, "decide");
    assert.notEqual(a.id, b.id);
    assert.equal(b.managedRevision, 2);
    assert.equal(b.resolvedModel, null);
    for (const record of [
      await db.prisma.analysis.findUniqueOrThrow({ where: { id: a.id } }),
      await db.prisma.analysisUsage.findFirstOrThrow({ where: { analysisId: a.id } })
    ]) {
      assert.equal(record.provider, "jev");
      assert.equal(record.model, "jev-latest");
      assert.equal(record.resolvedModel, "jev-1.16.0");
      assert.equal(record.managedRevision, 1);
      assert.equal(record.configurationRevision, 1);
      assert.ok(!JSON.stringify(record).includes(env.AI_JEV_API_KEY));
    }
  });

  it("fences consent withdrawal during a BYOK decision while retaining usage", async t => {
    await save(setting());
    const a = await worker.requestSynthetic(fixture, 1, "decide");
    const mock = t.mock.method(globalThis, "fetch", async (_url, init) => {
      assert.equal(init.headers.Authorization, "Bearer " + secret);
      await save({ ...setting(1), mode: "disabled", consent: false, keys: {}, capabilities: {} });
      await db.prisma.analysisUsage.updateMany({ where: { analysisId: a.id }, data: { recoverAfter: new Date(0) } });
      await worker.reconcileAnalysisUsage();
      return Response.json({ model: "jev-1.16.0", answers: { q0: { type: "noul", noul: 0.9 } },
        usage: { input_tokens: 10, output_tokens: 2 } });
    });
    await run(a.id);
    assert.equal(mock.mock.callCount(), 1);
    assert.equal(await worker.readSynthetic(fixture, 1, "decide"), null);
    const stale = await db.prisma.analysis.findUniqueOrThrow({ where: { id: a.id } });
    assert.equal(stale.status, "STALE");
    assert.equal(stale.decision, null);
    assert.equal((await db.readAI(fixture.organizationId)).usage.measured, 12);
  });
});
