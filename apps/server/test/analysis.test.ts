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

  it("rejects new and queued analysis after installation quarantine without reserving usage", async () => {
    const { id } = await ai.requestSynthetic(fixture, 1, "generate");
    await db.gitHubInstallation.update({
      where: { id: fixture.installationId }, data: { verifiedAt: null }
    });
    await assert.rejects(ai.requestSynthetic(fixture, 2, "generate"), /Repository unavailable/);
    assert.equal(await ai.readSynthetic(fixture, 1, "generate"), null);
    await run(id);
    assert.equal((await get(id)).status, "FAILED");
    assert.equal(await db.analysisUsage.count({ where: { analysisId: id } }), 0);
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
    await db.analysisUsage.updateMany({ where: { analysisId: a.id }, data: { recoverAfter: new Date(0) } });
    await ai.cancelSynthetic(fixture, a.id);
    await Promise.all([pending, ai.reconcileAnalysisUsage()]);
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

  // Synchronize on a real lock wait instead of sleeping through the provider timeout.
  async function waitForBlock(tx: import("@backtrack/database").Prisma.TransactionClient, count = 1) {
    for (let i = 0; i < 200; i++) {
      const [row] = await tx.$queryRaw<{ blocked: number }[]>`
        WITH RECURSIVE waiters(pid) AS (
          SELECT pg_backend_pid()
          UNION
          SELECT l.pid FROM pg_locks l JOIN waiters w ON w.pid = ANY(pg_blocking_pids(l.pid))
          WHERE NOT l.granted
        )
        SELECT (count(*) - 1)::int AS blocked FROM waiters`;
      if (row && row.blocked >= count) return;
      await delay(10);
    }
    assert.fail("Expected a blocked admission or settlement");
  }

  it("protects near-deadline inference and blocked settlement after a contended insert", async () => {
    config.env.AI_TIMEOUT_MS = 25_000;
    const { id } = await ai.requestSynthetic(fixture, 1, "embed");
    const payload = { analysisId: id, attempt: 1 };
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let calls = 0;
    const provider: typeof sdk.fake = {
      ...sdk.fake, async invoke(request, signal) {
        if (++calls > 1) throw Error("Duplicate inference");
        entered.resolve();
        await release.promise;
        return { ...await sdk.fake.invoke(request, signal), usage: { input: 14, output: 0 } };
      }
    };
    let processing!: Promise<void>;
    const unlocked = await db.$transaction(async tx => {
      await tx.$executeRawUnsafe("LOCK TABLE analysis_usage IN SHARE MODE");
      processing = ai.processAnalysis(payload, { provider });
      await waitForBlock(tx);
      const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
      return row!.now;
    });
    try {
      await Promise.race([entered.promise, processing]);
      const where = { analysisId: id };
      const usage = await db.analysisUsage.findFirstOrThrow({ where });
      assert.ok(usage.recoverAfter);
      assert.ok(usage.recoverAfter.getTime() >= unlocked.getTime() + 40_000);
      // Advance the persisted timeline to the review's 30.154s sweep:
      // 4.630s before invocation, 24.635s inference, then waiting for a connection.
      await db.$executeRaw`UPDATE analysis_usage SET
        "createdAt" = (clock_timestamp() AT TIME ZONE 'UTC') - interval '30.154 seconds',
        "recoverAfter" = clock_timestamp() + interval '14.476 seconds'
        WHERE id = ${usage.id}`;
      await Promise.all([
        ai.processAnalysis(payload, { provider, transportRetry: true }),
        ai.processAnalysis(payload, { provider })
      ]);
      await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM analysis WHERE id = ${id} FOR UPDATE`;
        release.resolve();
        await waitForBlock(tx);
        await ai.reconcileAnalysisUsage();
        assert.equal((await tx.analysisUsage.findUniqueOrThrow({ where: { id: usage.id } })).outcome, "reserved");
      });
    } finally {
      release.resolve();
      await processing;
    }
    assert.equal(calls, 1);
    assert.equal((await get(id)).status, "SUCCEEDED");
    const rows = await db.analysisUsage.findMany({ where: { analysisId: id } });
    assert.deepEqual(rows.map(u => [u.outcome, u.chargedTokens]), [["success", 14]]);
  });

  it("keeps the winning settlement when recovery selected an expired reservation concurrently", async () => {
    const { id } = await ai.requestSynthetic(fixture, 1, "embed");
    const where = { analysisId: id };
    // Hold the row until settlement queues first and the sweeper queues second.
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const processing = ai.processAnalysis({ analysisId: id, attempt: 1 }, { provider: {
      ...sdk.fake, async invoke(request, signal) {
        entered.resolve();
        await release.promise;
        return sdk.fake.invoke(request, signal);
      }
    }});
    let sweep: Promise<void> | undefined;
    try {
      await Promise.race([entered.promise, processing]);
      await db.analysisUsage.updateMany({ where, data: { recoverAfter: new Date(0) } });
      await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM analysis WHERE id = ${id} FOR UPDATE`;
        release.resolve();
        await waitForBlock(tx);
        sweep = ai.reconcileAnalysisUsage();
        await waitForBlock(tx, 2);
      });
    } finally {
      release.resolve();
      await Promise.all([processing, sweep]);
    }
    assert.equal((await get(id)).status, "SUCCEEDED");
    assert.equal((await db.analysisUsage.findFirstOrThrow({ where })).outcome, "success");
  });

  it("recovers a process exit after admission once without repeating the call", async () => {
    const { id } = await ai.requestSynthetic(fixture, 1, "embed");
    const { spawnSync } = await import("node:child_process");
    const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
      import { processAnalysis } from "../worker/src/analysis.ts";
      import { fake } from "../../packages/intelligence/dist/index.js";
      await processAnalysis({ analysisId: process.argv[1], attempt: 1 }, {
        provider: { ...fake, async invoke() { process.exit(42); } }
      });
    `, id], { cwd: new URL("../", import.meta.url), env: { ...process.env, AI_PROVIDER: "fake" },
      timeout: 20000, encoding: "utf8" });
    assert.equal(child.status, 42, child.stderr);
    const where = { analysisId: id };
    const usage = await db.analysisUsage.findFirstOrThrow({ where });
    assert.ok(usage.recoverAfter);
    await ai.reconcileAnalysisUsage();
    assert.equal((await get(id)).status, "RUNNING");
    await db.analysisUsage.updateMany({ where, data: { recoverAfter: new Date(0) } });
    await Promise.all([ai.reconcileAnalysisUsage(), ai.reconcileAnalysisUsage(), run(id)]);
    await ai.reconcileAnalysisUsage();
    await run(id);
    assert.equal((await get(id)).failure, "unknown");
    const rows = await db.analysisUsage.findMany({ where });
    assert.deepEqual(rows.map(u => [u.outcome, u.chargedTokens]), [["unknown", config.env.AI_MAX_INPUT_BYTES]]);
  });

  it("accepts late measurements after expiry without publishing the recovered result", async () => {
    const { id } = await ai.requestSynthetic(fixture, 1, "embed");
    const where = { analysisId: id };
    await ai.processAnalysis({ analysisId: id, attempt: 1 }, { provider: {
      ...sdk.fake, async invoke(request, signal) {
        await db.analysisUsage.updateMany({ where, data: { recoverAfter: new Date(0) } });
        await ai.reconcileAnalysisUsage();
        return { ...await sdk.fake.invoke(request, signal), usage: { input: 14, output: 0 } };
      }
    }});
    await ai.reconcileAnalysisUsage();
    const row = await get(id);
    assert.equal(row.status, "FAILED");
    assert.equal(row.failure, "unknown");
    assert.equal(await ai.readSynthetic(fixture, 1, "embed"), null);
    const ledger = await db.analysisUsage.findFirstOrThrow({ where });
    assert.equal(ledger.outcome, "success");
    assert.equal(ledger.chargedTokens, 14);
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
