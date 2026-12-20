import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assertIntegrationPrerequisites, createFixture, destroyFixture, integrationGate } from "./helpers.js";
const integration = integrationGate({ describe, describeSkip: describe.skip });
integration("semantic maintenance", () => {
  it("bounds admission, delivery and reuse to current repository and revision", async () => {
    await assertIntegrationPrerequisites();
    const { env } = await import("@backtrack/config");
    env.AI_PROVIDER = "fake";
    const { prisma } = await import("@backtrack/database");
    const { maintenance } = await import("../src/intelligence/semantic.js");
    const { processAnalysis, cancelSynthetic } = await import("../../worker/src/analysis.js");
    const a = await createFixture(prisma), b = await createFixture(prisma);
    const where = { organizationId: a.organizationId };
    try {
      assert.equal((await maintenance({ ...where, repositoryId: b.repositoryId }, "analyze")).state, "unavailable");
      assert.equal((await maintenance(a)).state, "idle");
      await Promise.all([maintenance(a, "analyze"), maintenance(a, "analyze")]);
      const jobs = await prisma.analysis.findMany({ where });
      assert.equal(jobs.length, 7);
      for (const { id } of jobs) {
        await processAnalysis({ analysisId: id, attempt: 1 });
        await processAnalysis({ analysisId: id, attempt: 1 });
      }
      const result = await maintenance(a);
      assert.equal(result.covered, 7);
      assert.equal(result.pairs?.[0].left.number, 1);
      assert.equal(result.pairs?.[0].right.number, 2);
      assert.equal(await prisma.analysisUsage.count({ where }), 7);
      assert.equal((await maintenance(b)).covered, 0);
      env.SEMANTIC_DECISIONS = "off";
      assert.equal((await maintenance(a, "classify")).pairs?.[0].outcome, "similarity");
      env.SEMANTIC_DECISIONS = "on";
      await maintenance(a, "classify");
      const decisions = await prisma.analysis.findMany({ where: { ...where, operation: "decide" } });
      assert.equal(decisions.length, 11);
      for (const { id } of decisions) await processAnalysis({ analysisId: id, attempt: 1 });
      const classified = await maintenance(a);
      assert.equal(classified.pairs?.[0].outcome, "duplicate");
      assert.ok(classified.pairs?.some(p => p.outcome === "related"));
      assert.ok(classified.pairs?.some(p => p.outcome === "insufficient"));
      assert.equal(await prisma.analysisUsage.count({ where }), 18);
      const id = classified.pairs![0].id;
      for (const action of ["confirm","reject","dismiss"] as const) {
        await maintenance(a, { id, action, reviewerId: "fixture" });
        assert.equal((await maintenance(a)).pairs?.[0].feedback, action);
      }
      await assert.rejects(maintenance(b, { id, action: "confirm", reviewerId: "fixture" }));
      await prisma.analysis.update({ where: { id: jobs[0].id }, data: { revision: 9 } });
      assert.equal((await maintenance(a)).state, "stale");
      assert.equal((await maintenance(a)).covered, 6);
      env.AI_EMBEDDING_REVISION = "changed";
      assert.equal((await maintenance(a)).covered, 0);
      await assert.rejects(maintenance(a, { id, action: "confirm", reviewerId: "fixture" }));
      const repo = await prisma.repository.findUniqueOrThrow({ where: { id: a.repositoryId } });
      const other = await prisma.repository.create({ data: {
        ...where, installationId: repo.installationId, githubRepositoryId: repo.githubRepositoryId + 1n,
        ownerLogin: repo.ownerLogin, name: repo.name, fullName: repo.fullName,
        htmlUrl: repo.htmlUrl, defaultBranch: "main", isActive: true
      } });
      const sibling = { ...where, repositoryId: other.id };
      env.AI_EMBEDDING_REVISION = "v1";
      assert.equal((await maintenance(sibling)).covered, 0);
      await assert.rejects(maintenance(sibling, { id, action: "confirm", reviewerId: "fixture" }));
      env.AI_DAILY_REQUESTS = 0;
      await maintenance(sibling, "analyze");
      const refused = await prisma.analysis.findFirstOrThrow({ where: sibling });
      await processAnalysis({analysisId:refused.id, attempt:1});
      assert.equal((await maintenance(sibling, "analyze")).state,"budget");
      assert.equal(await prisma.analysis.count({where:sibling}),7);
      await prisma.analysis.update({where:{id:refused.id},data:{completedAt:new Date(0)}});
      await maintenance(sibling, "analyze");
      assert.equal(await prisma.analysis.count({where:sibling}),8);
      const pending = await prisma.analysis.findFirstOrThrow({where:{...sibling,status:"PENDING"}});
      assert.equal((await cancelSynthetic(a,pending.id)).count,0);
      assert.equal((await cancelSynthetic(sibling,pending.id)).count,1);
      await processAnalysis({analysisId:pending.id, attempt:1});
      assert.equal((await maintenance(sibling)).state,"cancelled");
      assert.equal(await prisma.analysisUsage.count({where:sibling}),0);
      await prisma.repository.update({where:{id:other.id},data:{isActive:false}});
      assert.equal((await maintenance(sibling)).state,"unavailable");
      env.AI_PROVIDER = "disabled";
      assert.equal((await maintenance(a, "analyze")).state, "disabled");
    } finally {
      const rows = await prisma.analysis.findMany({ where });
      await prisma.outboxEvent.deleteMany({ where: { dedupeKey: { in: rows.map(r => "analysis-" + r.id + "-1") } } });
      await prisma.analysisUsage.deleteMany({ where });
      await destroyFixture(prisma, a);
      await destroyFixture(prisma, b);
      await prisma.$disconnect();
    }
  });
});
