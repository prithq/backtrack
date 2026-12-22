import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertIntegrationPrerequisites,
  createFixture,
  destroyFixture,
  integrationGate
} from "./helpers.js";
import type { CommunicationTarget, Provider } from "@backtrack/intelligence";
const integration = integrationGate({ describe, describeSkip: describe.skip });
integration("maintenance communication", () => {
  async function setup() {
    await assertIntegrationPrerequisites();
    const { env } = await import("@backtrack/config");
    const { prisma: db } = await import("@backtrack/database");
    const { communication } = await import("../src/intelligence/communication.js");
    const { processAnalysis } = await import("../../worker/src/analysis.js");
    const a = await createFixture(db),
      b = await createFixture(db);
    const { organizationId, repositoryId } = a;
    const where = { organizationId };
    const previous = { ...env };
    env.AI_PROVIDER = "fake";
    env.AI_DAILY_REQUESTS = 50;
    env.AI_DAILY_TOKENS = 500000;
    const member = await db.member.findFirstOrThrow({ where });
    const run = (target: CommunicationTarget, admit = false) =>
      communication(
        organizationId,
        target.kind === "workspace" ? undefined : repositoryId,
        target,
        admit ? member.id : undefined
      );
    const deliver = (analysisId: string, provider?: Provider) =>
      processAnalysis({ analysisId, attempt: 1 }, { provider });
    const jobs = () => db.analysis.findMany({ where });
    const cleanup = async () => {
      Object.assign(env, previous);
      await db.outboxEvent.deleteMany({
        where: { dedupeKey: { in: (await jobs()).map((j) => "analysis-" + j.id + "-1") } }
      });
      await db.analysisUsage.deleteMany({ where });
      await destroyFixture(db, a);
      await destroyFixture(db, b);
      await db.$disconnect();
    };
    return { db, env, a, b, where, run, deliver, jobs, member, communication, cleanup };
  }
  const workspace = { kind: "workspace" } as const,
    repo = { kind: "repository" } as const;
  const reply = { kind: "reply", number: 1, intent: "acknowledge" } as const;
  it("requires explicit authorized admission, isolates scope and reuses each compatible result", async () => {
    const { db, a, b, run, deliver, jobs, member, communication, where, cleanup } = await setup();
    try {
      assert.equal((await communication(a.organizationId, b.repositoryId, repo)).state, "empty");
      assert.equal((await run({ ...reply, intent: "testing" }, true)).state, "abstained");
      await db.member.update({ where: { id: member.id }, data: { role: "member" } });
      await assert.rejects(run(workspace, true));
      await db.member.update({ where: { id: member.id }, data: { role: "owner" } });
      for (const target of [workspace, repo, reply]) assert.equal((await run(target)).state, "idle");
      assert.equal((await jobs()).length, 0);
      for (const target of [workspace, repo, reply]) {
        await Promise.all([run(target, true), run(target, true)]);
        const job = (await jobs()).find((j) => j.status === "PENDING")!;
        await Promise.all([deliver(job.id), deliver(job.id)]);
        assert.equal((await run(target, true)).state, "complete");
      }
      assert.equal((await jobs()).length, 3);
      assert.equal(await db.analysisUsage.count({ where }), 3);
      await db.repository.update({
        where: { id: a.repositoryId },
        data: { gateRequireEnvironment: true }
      });
      assert.equal((await run(repo)).state, "stale");
      assert.equal((await jobs()).length, 3);
      await db.outboxEvent.deleteMany({
        where: { dedupeKey: { in: (await jobs()).map((j) => "analysis-" + j.id + "-1") } }
      });
      await db.repository.delete({ where: { id: a.repositoryId } });
      assert.equal((await jobs()).length, 0);
      assert.equal(await db.analysisUsage.count({ where }), 3);
    } finally {
      await cleanup();
    }
  });
  it("fences consent and capability, inspects budgets without admission and only recovers unspent failures", async () => {
    const { db, env, a, where, run, deliver, jobs, cleanup } = await setup();
    try {
      env.AI_DAILY_REQUESTS = 0;
      assert.equal((await run(repo, true)).state, "budget");
      assert.equal((await jobs()).length, 0);
      env.AI_DAILY_REQUESTS = 20;
      await run(repo, true);
      env.AI_PROVIDER = "disabled";
      await deliver((await jobs())[0].id);
      assert.equal((await run(repo)).state, "disabled");
      env.AI_PROVIDER = "fake";
      assert.equal((await run(repo)).state, "configuration");
      assert.equal((await jobs()).length, 1);
      await run(repo, true);
      assert.equal((await jobs()).length, 2);
      await db.workspaceAI.create({
        data: { organizationId: a.organizationId, configuration: {}, vault: {}, revision: 1 }
      });
      await deliver((await jobs()).find((j) => j.status === "PENDING")!.id);
      assert.equal((await run(repo)).state, "consent");
      await db.workspaceAI.update({ where, data: { consentAt: new Date() } });
      assert.equal((await run(repo)).state, "unavailable");
      await db.workspaceAI.delete({ where });
      assert.equal(await db.analysisUsage.count({ where }), 0);
      const job = (await jobs()).find((j) => !j.dedupeKey.startsWith("retired"))!;
      await db.analysisUsage.create({
        data: {
          ...where,
          repositoryId: a.repositoryId,
          analysisId: job.id,
          attempt: 1,
          operation: "generate",
          provider: "fake",
          model: job.model,
          chargedTokens: 2,
          outcome: "unknown",
          createdAt: new Date(0)
        }
      });
      await run(repo, true);
      assert.equal((await jobs()).length, 2);
    } finally {
      await cleanup();
    }
  });
  it("fences obsolete pending and running evidence and never repeats invalid or uncertain calls", async () => {
    const { db, a, where, run, deliver, jobs, cleanup } = await setup();
    const { communicationPlan } = await import("@backtrack/database/communication");
    try {
      await run(repo, true);
      await db.analysis.update({ where: { id: (await jobs())[0].id }, data: { revision: 2 } });
      await deliver((await jobs())[0].id);
      assert.equal(await db.analysisUsage.count({ where }), 0);
      await run(workspace, true);
      const current = await db.$transaction((tx) =>
        communicationPlan(tx, a.organizationId, undefined, workspace)
      );
      if (current.state !== "available") throw Error("missing plan");
      const provider = current.job.provider;
      await deliver((await jobs()).find((j) => j.status === "PENDING")!.id, {
        ...provider,
        async invoke(request, signal) {
          await db.repository.update({
            where: { id: a.repositoryId },
            data: { gateRequireEnvironment: true }
          });
          return provider.invoke(request, signal);
        }
      });
      assert.equal((await run(workspace)).state, "stale");
      for (const [number, outcome] of [
        [1, "invalid"],
        [2, "provider"]
      ] as const) {
        const target = { ...reply, number };
        await run(target, true);
        await deliver((await jobs()).find((j) => j.status === "PENDING")!.id, {
          ...provider,
          async invoke() {
            if (number === 2) throw Error("unknown");
            return { value: { text: "I will merge tomorrow" }, usage: { input: 42, output: 3 } };
          }
        });
        assert.equal((await run(target, true)).state, outcome);
      }
      assert.equal((await jobs()).length, 4);
      assert.equal(await db.analysisUsage.count({ where }), 3);
    } finally {
      await cleanup();
    }
  });
  it("binds replies to current Gate findings and confirmed comparisons without implicit inference", async () => {
    const { db, a, env, run, deliver, jobs, cleanup } = await setup();
    try {
      env.SEMANTIC_DECISIONS = "on";
      const { maintenance } = await import("../src/intelligence/semantic.js");
      const finish = async () => {
        for (const job of await jobs()) if (job.status === "PENDING") await deliver(job.id);
      };
      const reproduction = { ...reply, intent: "reproduction" } as const;
      const related = { ...reply, intent: "related" } as const;
      assert.equal((await run(reproduction, true)).state, "abstained");
      await maintenance(a, { gate: "assess" });
      await finish();
      await run(reproduction, true);
      await finish();
      assert.equal((await run(reproduction)).state, "complete");
      const gate = await maintenance(a, { gate: "inspect" });
      await maintenance(a, {
        gate: "review",
        id: gate.rows![0].id!,
        feedback: "dismiss",
        reviewerId: a.userId
      });
      assert.equal((await run(reproduction)).state, "abstained");
      assert.equal((await run(related, true)).state, "abstained");
      assert.equal((await jobs()).length, 10);
      await maintenance(a, "analyze");
      await finish();
      await maintenance(a, "classify");
      await finish();
      const pairs = (await maintenance(a)).pairs!;
      const pair = pairs.find((p) => p.left.number === 1 && p.right.number === 2)!;
      await run(related, true);
      await finish();
      assert.equal((await run(related)).state, "complete");
      await maintenance(a, { action: "confirm", id: pair.id, reviewerId: a.userId });
      const changed = await run(related);
      assert.equal(changed.state, "stale");
      assert.ok("snapshot" in changed && changed.snapshot.priorities[0].evidence.relation?.confirmed);
      assert.equal(
        await db.analysis.count({ where: { organizationId: a.organizationId, operation: "generate" } }),
        2
      );
    } finally {
      await cleanup();
    }
  });
  it("replaces only settled discarded executions under the restored anchor", async () => {
    const { db, where, a, env, run, deliver, jobs, cleanup } = await setup();
    const { communicationPlan } = await import("@backtrack/database/communication");
    const active = (isActive: boolean) =>
      db.repository.update({ where: { id: a.repositoryId }, data: { isActive } });
    try {
      await run(workspace, true);
      for (let cycle = 1; cycle <= 2; cycle++) {
        const pending = (await jobs()).find((row) => row.status === "PENDING")!;
        const plan = await communicationPlan(db, a.organizationId, undefined, workspace);
        assert.ok(plan.state === "available");
        const provider = plan.job.provider;
        await deliver(pending.id, {
          ...provider,
          async invoke(request, signal) {
            await active(false);
            return provider.invoke(request, signal);
          }
        });
        await active(true);
        const ledger = await db.analysisUsage.findFirstOrThrow({ where: { analysisId: pending.id } });
        assert.equal(ledger.outcome, "success");
        assert.equal((await run(workspace)).state, "stale");
        assert.equal((await jobs()).length, cycle);
        if (cycle === 1) {
          for (const outcome of ["unknown", "reserved"]) {
            await db.analysisUsage.update({ where: { id: ledger.id }, data: { outcome } });
            assert.equal((await run(workspace, true)).state, "stale");
          }
          await db.analysisUsage.update({ where: { id: ledger.id }, data: { outcome: "success" } });
          env.AI_DAILY_REQUESTS = 1;
          assert.equal((await run(workspace, true)).state, "stale");
          assert.equal((await jobs()).length, 1);
          env.AI_DAILY_REQUESTS = 50;
        }
        const results = await Promise.all([run(workspace, true), run(workspace, true)]);
        assert.deepEqual(results.map((r) => r.state), ["pending", "pending"]);
        await deliver(pending.id);
        const rows = await jobs();
        assert.equal(rows.length, cycle + 1);
        assert.equal(rows.filter((j) => j.status === "STALE" && !j.finding).length, cycle);
        assert.equal(rows.find((j) => j.status === "PENDING")!.dedupeKey, pending.dedupeKey);
        assert.equal(await db.outboxEvent.count({
          where: { dedupeKey: { in: rows.map((j) => "analysis-" + j.id + "-1") } }
        }), cycle + 1);
        assert.equal(await db.analysisUsage.count({ where }), cycle);
        assert.deepEqual(await db.analysisUsage.findUnique({ where: { id: ledger.id } }), ledger);
      }
      await deliver((await jobs()).find((j) => j.status === "PENDING")!.id);
      assert.equal((await run(workspace, true)).state, "complete");
      assert.equal((await jobs()).length, 3);
      assert.equal(await db.analysisUsage.count({ where }), 3);
    } finally {
      await cleanup();
    }
  });
});
