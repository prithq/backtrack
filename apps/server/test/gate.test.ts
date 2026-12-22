import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertIntegrationPrerequisites,
  createFixture,
  destroyFixture,
  integrationGate
} from "./helpers.js";

const integration = integrationGate({ describe, describeSkip: describe.skip });
integration("contribution gate", () => {
  it("isolates explicit admission, reuses current decisions and fences old deliveries", async () => {
    await assertIntegrationPrerequisites();
    const { env } = await import("@backtrack/config");
    const { prisma } = await import("@backtrack/database");
    const { maintenance } = await import("../src/intelligence/semantic.js");
    const { processAnalysis } = await import("../../worker/src/analysis.js");
    const a = await createFixture(prisma),
      b = await createFixture(prisma);
    const where = { organizationId: a.organizationId };
    const inspect = () => maintenance(a, { gate: "inspect" });
    const admit = () => maintenance(a, { gate: "assess" });
    const deliver = (analysisId: string) => processAnalysis({ analysisId, attempt: 1 });
    const initial = { ...env };
    const issued = new Set<string>();
    try {
      env.AI_PROVIDER = "fake";
      assert.equal(
        (await maintenance({ ...where, repositoryId: b.repositoryId }, { gate: "assess" })).state,
        "unavailable"
      );
      assert.equal((await inspect()).rows?.length, 9);
      env.AI_DAILY_REQUESTS = 0;
      await admit();
      assert.equal(await prisma.analysis.count({ where }), 0);
      env.AI_DAILY_REQUESTS = 20;
      await Promise.all([admit(), admit()]);
      const jobs = await prisma.analysis.findMany({ where, orderBy: { source: "asc" } });
      jobs.sort((a, b) => Number(a.source.split("/").pop()) - Number(b.source.split("/").pop()));
      assert.equal(jobs.length, 9);
      assert.ok(jobs.every((j) => j.source.startsWith("maintenance/gate/")));
      await deliver(jobs[0].id);
      await deliver(jobs[0].id);
      await admit();
      assert.equal(await prisma.analysis.count({ where }), 9);
      assert.equal(await prisma.analysisUsage.count({ where }), 1);
      assert.ok((await inspect()).rows?.[0].assessment);
      const review = {
        gate: "review",
        id: (await inspect()).rows![0].id!,
        reviewerId: a.userId,
        feedback: "accept"
      } as const;
      await maintenance(a, review);
      await maintenance(a, { ...review, feedback: "disagree" });
      assert.equal((await inspect()).rows?.[0].feedback, "disagree");
      assert.equal(await prisma.gateReview.count({ where: { analysisId: jobs[0].id } }), 2);
      await assert.rejects(maintenance(b, review));
      assert.equal(await prisma.analysisUsage.count({ where }), 1);
      env.SEMANTIC_DECISIONS = "off";
      await deliver(jobs[1].id);
      assert.equal((await inspect()).state, "decisions");
      env.SEMANTIC_DECISIONS = "on";
      assert.equal((await inspect()).rows?.[1].eligible, true);
      await admit();
      assert.equal(await prisma.analysis.count({ where }), 10);
      await prisma.workspaceAI.create({ data: { ...where, revision: 1, configuration: {}, vault: {} } });
      await deliver(jobs[2].id);
      assert.equal((await inspect()).state, "disabled");
      await prisma.workspaceAI.update({ where, data: { consentAt: new Date() } });
      assert.equal((await admit()).state, "decisions");
      await prisma.workspaceAI.delete({ where });
      await prisma.analysis.update({ where: { id: jobs[2].id }, data: { attempts: 1 } });
      assert.equal((await inspect()).rows?.[2].eligible, false);
      await prisma.analysis.update({ where: { id: jobs[0].id }, data: { decision: { answers: [] } } });
      assert.equal((await inspect()).rows?.[0].status, "STALE");
      await prisma.analysis.update({ where: { id: jobs[0].id }, data: { revision: 9 } });
      assert.equal((await inspect()).rows?.[0].status, "STALE");
      await maintenance(a, { gate: "profile", requireEnvironment: true });
      await assert.rejects(maintenance(a, review));
      await deliver(jobs[3].id);
      assert.equal(await prisma.analysisUsage.count({ where }), 1);
      assert.ok((await inspect()).rows?.every((r) => !r.assessment));
      for (const row of await prisma.analysis.findMany({ where }))
        issued.add("analysis-" + row.id + "-1");
      await prisma.repository.delete({ where: { id: a.repositoryId } });
      assert.equal(await prisma.analysis.count({ where }), 0);
      assert.equal(await prisma.gateReview.count({ where: { analysisId: jobs[0].id } }), 0);
    } finally {
      Object.assign(env, initial);
      await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { in: [...issued] } } });
      await prisma.analysisUsage.deleteMany({ where });
      await destroyFixture(prisma, a);
      await destroyFixture(prisma, b);
      await prisma.$disconnect();
    }
  });

  it("F5 binds comparison evidence to the current sample and compatible space only", async () => {
    await assertIntegrationPrerequisites();
    const { env } = await import("@backtrack/config");
    const { prisma } = await import("@backtrack/database");
    const { maintenance } = await import("../src/intelligence/semantic.js");
    const { processAnalysis } = await import("../../worker/src/analysis.js");
    const a = await createFixture(prisma);
    const where = { organizationId: a.organizationId, repositoryId: a.repositoryId };
    const initial = { ...env };
    const inspect = async () => (await maintenance(a, { gate: "inspect" })).rows!;
    const deliver = (analysisId: string) => processAnalysis({ analysisId, attempt: 1 });
    try {
      Object.assign(env, {
        AI_PROVIDER: "fake",
        SEMANTIC_DECISIONS: "on",
        AI_DAILY_REQUESTS: 60,
        AI_DAILY_TOKENS: 500000
      });
      const empty = await inspect();
      assert.ok(empty.every((r) => r.relationshipCoverage === "unavailable"));
      await maintenance(a, "analyze");
      const jobs = await prisma.analysis.findMany({ where });
      const first = jobs.find((j) => j.source === "maintenance/issue/1")!;
      await deliver(first.id);
      const partial = await inspect();
      assert.equal(partial[0].relationshipCoverage, "embedded");
      assert.deepEqual(partial[0].relationships, []);
      assert.equal(partial[1].relationshipCoverage, "unavailable");
      for (const j of jobs) await deliver(j.id);
      assert.equal(await prisma.analysis.count({ where }), 7);
      assert.equal(
        (await inspect()).find((r) => r.source.number === 8)?.relationshipCoverage,
        "unavailable"
      );
      await maintenance(a, "classify");
      assert.ok(
        (await inspect())[0].relationships.some((p) => p.other === 2 && p.outcome === "pending")
      );
      for (const job of await prisma.analysis.findMany({ where: { ...where, status: "PENDING" } }))
        await deliver(job.id);
      const pair = (await maintenance(a)).pairs!.find(
        (p) => p.left.number === 1 && p.right.number === 2
      )!;
      assert.equal(pair.outcome, "duplicate");
      for (const action of ["confirm", "reject", "dismiss"] as const) {
        await maintenance(a, { id: pair.id, action, reviewerId: a.userId });
        const rows = await inspect();
        assert.deepEqual(
          rows[0].relationships.find((r) => r.other === 2),
          { other: 2, outcome: "duplicate", feedback: action }
        );
        assert.equal(rows.find((r) => r.source.number === 8)?.relationshipCoverage, "unavailable");
      }
      env.AI_EMBEDDING_REVISION = "other";
      assert.equal((await inspect())[0].relationshipCoverage, "stale");
      env.AI_EMBEDDING_REVISION = initial.AI_EMBEDDING_REVISION;
      await prisma.analysis.update({ where: { id: first.id }, data: { revision: 2 } });
      const rows = await inspect();
      assert.equal(rows[0].relationshipCoverage, "stale");
      assert.deepEqual(rows[0].relationships, []);
      assert.equal(await prisma.analysisUsage.count({ where }), 18);
      assert.equal(await prisma.analysis.count({ where }), 18);
    } finally {
      Object.assign(env, initial);
      const jobs = await prisma.analysis.findMany({ where });
      await prisma.outboxEvent.deleteMany({
        where: { dedupeKey: { in: jobs.map((j) => "analysis-" + j.id + "-1") } }
      });
      await prisma.analysisUsage.deleteMany({ where });
      await destroyFixture(prisma, a);
      await prisma.$disconnect();
    }
  });
});
