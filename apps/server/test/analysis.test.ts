import assert from "node:assert/strict";
import { after, before, beforeEach, afterEach, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  assertIntegrationPrerequisites, createFixture, destroyFixture,
  integrationGate, type Fixture
} from "./helpers.js";

const integration = integrationGate({ describe, describeSkip: describe.skip });

integration("synthetic analysis", () => {
  let fixture: Fixture;
  let ai: typeof import("../../worker/src/analysis.ts");
  let db: typeof import("@backtrack/database").prisma;
  let config: typeof import("@backtrack/config");
  let sdk: typeof import("../../../packages/intelligence/dist/index.js");
  const get = (id: string) => db.analysis.findUniqueOrThrow({ where: { id } });
  const run = (id: string) => ai.processAnalysis({ analysisId: id, attempt: 1 });

  before(async () => {
    process.env.AI_PROVIDER = "disabled";
    await assertIntegrationPrerequisites({ requireRedis: true });
    config = await import("@backtrack/config");
    db = (await import("@backtrack/database")).prisma;
    ai = await import("../../worker/src/analysis.ts");
    sdk = await import("../../../packages/intelligence/dist/index.js");
  });

  beforeEach(async () => {
    Object.assign(config.env, config.aiSchema.parse({ AI_PROVIDER: "fake" }));
    fixture = await createFixture(db);
  });
  afterEach(async () => {
    const where = { organizationId: fixture.organizationId };
    const jobs = await db.analysis.findMany({ where });
    await db.outboxEvent.deleteMany({ where: { OR: jobs.map(job => ({
      dedupeKey: { startsWith: "analysis-" + job.id + "-" }
    })) } });
    await db.analysisUsage.deleteMany({ where });
    await destroyFixture(db, fixture);
  });
  after(async () => {
    await (await import("@backtrack/queue")).closeProducers();
    await db.$disconnect();
  });

  it("defaults off and rejects invalid limits or missing credentials", async () => {
    assert.equal(config.aiSchema.parse({}).AI_PROVIDER, "disabled");
    for (const bad of [{ AI_PROVIDER: "gemini" }, { AI_PROVIDER: "other" },
      { AI_MAX_RETRIES: 4 }, { AI_CONCURRENCY: 0 }, { AI_TIMEOUT_MS: -1 }])
      assert.equal(config.aiSchema.safeParse(bad).success, false);
    config.env.AI_PROVIDER = "disabled";
    await assert.rejects(ai.requestSynthetic(fixture, 1, "generate"), /disabled/);
    assert.equal(await db.analysis.count({ where: { repositoryId: fixture.repositoryId } }), 0);
  });

  it("publishes concurrent duplicate requests once and runs both operations through BullMQ", async t => {
    const fetch = t.mock.method(globalThis, "fetch", () => { throw Error("unexpected network"); });
    const { startAnalysisWorker } = await import("../../worker/src/lifecycle.ts");
    const { dispatchOutboxEvent } = await import("../../worker/src/outbox-dispatch.ts");
    const worker = startAnalysisWorker();
    try {
      const [a,b,c] = await Promise.all([
        ai.requestSynthetic(fixture, 1, "generate"),
        ai.requestSynthetic(fixture, 1, "generate"),
        ai.requestSynthetic(fixture, 1, "embed")
      ]);
      assert.equal(a.id, b.id);
      assert.equal(await db.outboxEvent.count({ where: { dedupeKey: "analysis-" + a.id + "-1" } }), 1);
      // Claim only our two intents. The global sweep can publish unrelated
      // maintenance actions left pending by other suites.
      for (const { id } of [a, c]) {
        const claim = { lockedBy: "fixture-" + id, lockedAt: new Date() };
        const event = await db.outboxEvent.update({
          where: { dedupeKey: "analysis-" + id + "-1", status: "PENDING", lockedAt: null },
          data: claim
        });
        await dispatchOutboxEvent({ ...event, ...claim });
        const published = await db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
        assert.equal(published.status, "PUBLISHED");
      }
      for (let i = 0; i < 150; i++) {
        if ((await get(a.id)).status === "SUCCEEDED" && (await get(c.id)).status === "SUCCEEDED") break;
        await delay(50);
      }
      const row = await ai.readSynthetic(fixture, 1, "generate");
      assert.equal(row?.status, "SUCCEEDED");
      assert.equal(sdk.finding.parse(row.finding).provider, "fake");
      assert.equal((await ai.readSynthetic(fixture, 1, "embed"))?.embedding.length, sdk.dimensions);
      const wrong = { ...fixture, organizationId: "other" };
      assert.equal(await ai.readSynthetic(wrong, 1, "embed"), null);
      assert.equal(await ai.readSynthetic({ ...fixture, repositoryId: "other" }, 1, "embed"), null);
      await assert.rejects(ai.requestSynthetic(wrong, 1, "generate"), { code: "P2003" });
      await run(a.id);
      const usage = await db.analysisUsage.findMany({ where: { organizationId: fixture.organizationId } });
      assert.equal(usage.length, 2);
      assert.ok(usage.every(u => u.inputTokens === null && u.chargedTokens > 0));
      assert.equal(fetch.mock.callCount(), 0);
    } finally {
      await worker.close();
    }
  });

  for (const key of ["AI_DAILY_REQUESTS", "AI_DAILY_TOKENS"] as const) {
    it("serializes competing reservations for " + key, async () => {
      config.env[key] = key === "AI_DAILY_REQUESTS" ? 1 : 7000;
      const a = await ai.requestSynthetic(fixture, 1, "generate");
      const b = await ai.requestSynthetic(fixture, 1, "embed");
      await Promise.all([run(a.id), run(b.id), run(a.id)]);
      const rows = await db.analysis.findMany({ where: { repositoryId: fixture.repositoryId } });
      assert.deepEqual(rows.map(r => r.status).sort(), ["FAILED", "SUCCEEDED"]);
      assert.equal(rows.find(r => r.status === "FAILED")?.failure, "budget");
      assert.equal(await db.analysisUsage.count({ where: { repositoryId: fixture.repositoryId } }), 1);
    });
  }

  it("fences in-flight results and retains measured usage across revisions", async () => {
    const a = await ai.requestSynthetic(fixture, 1, "generate");
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const pending = ai.processAnalysis({ analysisId: a.id, attempt: 1 }, { provider: {
      ...sdk.fake, async invoke(request, signal) {
        entered.resolve();
        await release.promise;
        return { ...await sdk.fake.invoke(request, signal), usage: { input: 8, output: 4 } };
      }
    }});
    await entered.promise;
    const b = await ai.requestSynthetic(fixture, 2, "generate");
    release.resolve();
    await pending;
    assert.notEqual(a.fingerprint, b.fingerprint);
    assert.equal((await get(a.id)).status, "STALE");
    assert.equal((await get(a.id)).finding, null);
    assert.equal((await db.analysisUsage.findFirstOrThrow({ where: { analysisId: a.id } })).chargedTokens, 12);
    await assert.rejects(ai.requestSynthetic(fixture, 1, "embed"), /Superseded/);
    await ai.cancelSynthetic(fixture, b.id);
    await run(b.id);
    assert.equal((await get(b.id)).status, "CANCELLED");
  });

  it("cancels a running call without losing the reservation", async () => {
    const a = await ai.requestSynthetic(fixture, 1, "generate");
    const entered = Promise.withResolvers<void>();
    const pending = ai.processAnalysis({ analysisId: a.id, attempt: 1 }, { provider: {
      ...sdk.fake, async invoke(request, signal) {
        entered.resolve();
        await delay(2000, null, { signal });
        return sdk.fake.invoke(request, signal);
      }
    }});
    await entered.promise;
    await ai.cancelSynthetic(fixture, a.id);
    await pending;
    assert.equal((await get(a.id)).status, "CANCELLED");
    const usage = await db.analysisUsage.findFirstOrThrow({ where: { analysisId: a.id } });
    assert.equal(usage.outcome, "cancelled");
    assert.ok(usage.chargedTokens > 0);
  });

  it("settles exhausted analysis dispatch atomically and ignores repeated releases", async () => {
    const { releaseClaimedOutboxEvent } = await import("../../worker/src/outbox-dispatch.ts");
    const a = await ai.requestSynthetic(fixture, 1, "generate");
    const claim = { lockedBy: "fixture-" + a.id, lockedAt: new Date() };
    const event = await db.outboxEvent.update({
      where: { dedupeKey: "analysis-" + a.id + "-1" },
      data: { ...claim, attempts: config.env.OUTBOX_MAX_ATTEMPTS - 1 }
    });
    const release = (lockedBy: string) => releaseClaimedOutboxEvent({ ...event, ...claim, lockedBy }, Error("offline"));
    assert.equal(await release("lost"), "stale");
    assert.equal((await get(a.id)).status, "PENDING");
    assert.equal(await release(claim.lockedBy), "failed");
    assert.equal(await release(claim.lockedBy), "stale");
    assert.equal((await get(a.id)).failure, "dispatch");
    assert.equal((await db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).status, "FAILED");
    assert.equal(await db.analysisUsage.count({ where: { analysisId: a.id } }), 0);
  });

  it("reconciles abandoned reservations once while preserving stale and cancelled states", async () => {
    for (const [operation, status] of [["generate", "CANCELLED"], ["embed", "STALE"], ["decide", "RUNNING"]] as const) {
      const a = await ai.requestSynthetic(fixture, 1, operation);
      await run(a.id);
      await db.analysis.update({ where: { id: a.id }, data: { status } });
      const usage = await db.analysisUsage.update({
        where: { analysisId_attempt: { analysisId: a.id, attempt: 1 } },
        data: { outcome: "reserved", createdAt: new Date(Date.now() - 60000) }
      });
      await ai.reconcileAnalysisUsage();
      await ai.reconcileAnalysisUsage();
      await run(a.id);
      assert.equal((await get(a.id)).status, status === "RUNNING" ? "FAILED" : status);
      const ledger = await db.analysisUsage.findMany({ where: { analysisId: a.id } });
      assert.equal(ledger.length, 1);
      assert.equal(ledger[0].outcome, "unknown");
      assert.equal(ledger[0].chargedTokens, usage.chargedTokens);
    }
  });

  it("keeps unknown spend when transport retries an interrupted settlement", async () => {
    const a = await ai.requestSynthetic(fixture, 1, "generate");
    const payload = { analysisId: a.id, attempt: 1 };
    await run(a.id);
    // Recreate the committed reservation before settlement.
    await db.analysis.update({ where: { id: a.id }, data: {
      status: "RUNNING", completedAt: null, finding: (await import("@backtrack/database")).Prisma.DbNull
    } });
    await db.analysisUsage.updateMany({ where: { analysisId: a.id }, data: { outcome: "reserved" } });
    await ai.processAnalysis(payload, { transportRetry: true });
    assert.equal((await get(a.id)).failure, "unknown");
    const usage = await db.analysisUsage.findMany({ where: { analysisId: a.id } });
    assert.equal(usage.length, 1);
    assert.equal(usage[0].outcome, "unknown");
  });

  it("settles unusable measurements without reducing the reservation", async () => {
    const a = await ai.requestSynthetic(fixture, 1, "embed");
    await ai.processAnalysis({ analysisId: a.id, attempt: 1 }, { provider: {
      ...sdk.fake, async invoke() { return { value: Array(768).fill(1), usage: { input: -50, output: 0 } }; }
    }});
    assert.equal((await get(a.id)).status, "SUCCEEDED");
    const usage = await db.analysisUsage.findFirstOrThrow({ where: { analysisId: a.id } });
    assert.equal(usage.inputTokens, null);
    assert.equal(usage.outputTokens, 0);
    assert.equal(usage.chargedTokens, config.env.AI_MAX_INPUT_BYTES);
  });

  it("bounds transient retries and records malformed provider usage", async () => {
    const a = await ai.requestSynthetic(fixture, 1, "generate");
    const provider = { ...sdk.fake, async invoke() { throw new sdk.Failure("transient"); } };
    for (const attempt of [1, 1, 2, 3])
      await ai.processAnalysis({ analysisId: a.id, attempt }, { provider });
    assert.equal((await get(a.id)).attempts, 2);
    assert.equal((await get(a.id)).status, "FAILED");
    const b = await ai.requestSynthetic(fixture, 2, "generate");
    await ai.processAnalysis({ analysisId: b.id, attempt: 1 }, { provider: {
      ...sdk.fake, async invoke() { return { value: {}, usage: { input: 9 } }; }
    }});
    assert.equal((await get(b.id)).failure, "invalid");
    const usage = await db.analysisUsage.findFirstOrThrow({ where: { analysisId: b.id } });
    assert.equal(usage.inputTokens, 9);
    assert.ok(usage.chargedTokens > 9);
  });
});
