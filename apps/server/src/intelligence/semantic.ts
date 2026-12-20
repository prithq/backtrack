import { env } from "@backtrack/config";
import { lockWorkspace, prisma, type Prisma } from "@backtrack/database";
import { documents, clusters, comparison, candidates, cosine, type Scope } from "@backtrack/intelligence";

type Tx = Prisma.TransactionClient;
type Job = ReturnType<typeof comparison> | ReturnType<typeof documents>[number];

async function load(tx: Tx, scope: Scope, jobs: Job[], admit: boolean) {
  const rows = await tx.analysis.findMany({ where: { ...scope,
    dedupeKey: { in: jobs.map(job => job.data.dedupeKey) } }, take: jobs.length });
  const results = [];
  for (const job of jobs) {
    const { data } = job;
    let row = rows.find(r => r.dedupeKey === data.dedupeKey);
    if (!row && admit) {
      row = await tx.analysis.create({ data });
      await tx.outboxEvent.create({ data: { eventType: "analysis.synthetic.requested",
        dedupeKey: "analysis-" + row.id + "-1", payload: { analysisId: row.id, attempt: 1 } } });
    }
    const valid = row && Object.entries(data).every(([key, value]) => row![key as keyof typeof row] === value);
    results.push({ job, row: valid ? row : undefined, stale: !!row && (!valid || row.status === "STALE") });
  }
  return results;
}

export function maintenance({ organizationId, repositoryId }: Scope, admit = false) {
  const scope = { organizationId, repositoryId };
  return prisma.$transaction(async tx => {
    await lockWorkspace(tx, organizationId);
    const repository = await tx.repository.findFirst({ where: { id: repositoryId, organizationId,
      availability: "AVAILABLE", isActive: true, isArchived: false }, select: { id: true } });
    if (!repository) return { state: "unavailable" };
    if (env.AI_PROVIDER !== "fake" || await tx.workspaceAI.count({ where: { organizationId } }))
      return { state: env.AI_PROVIDER === "disabled" ? "disabled" : "unavailable" };
    const jobs = documents(scope, env.AI_EMBEDDING_REVISION);
    const entries = await load(tx, scope, jobs, admit);
    const ready = entries.flatMap(({ row, job }) => row?.status === "SUCCEEDED" &&
      Number.isFinite(cosine(row.embedding, row.embedding)) ? [{ item: job.item, embedding: row.embedding }] : []);
    const pairs = candidates(ready);
    const decisions = env.SEMANTIC_DECISIONS === "on";
    const comparisons = pairs.map(({ left, right }) => comparison(scope, env.AI_EMBEDDING_REVISION, left, right));
    const assessments = decisions && comparisons.length ? await load(tx, scope, comparisons, admit) : [];
    const all = [...entries, ...assessments];
    const findings = pairs.map((pair, i) => {
      const row = assessments[i]?.row;
      const decision = row?.status === "SUCCEEDED" ? row.decision as Prisma.JsonObject : null;
      const answer = (decision?.answers as Prisma.JsonObject[] | undefined)?.[0];
      return { ...pair, id: comparisons[i].data.dedupeKey, decision,
        outcome: decision ? String(answer?.answer ?? "insufficient") : "similarity",
        analyzed: row?.completedAt ?? null };
    });
    const state = all.some(e => e.stale) ? "stale"
      : all.some(e => e.row?.failure === "budget") ? "budget"
      : all.some(e => e.row?.status === "FAILED") ? "failed"
      : all.some(e => ["PENDING", "RUNNING"].includes(e.row?.status ?? "")) ? "pending"
      : ready.length === entries.length ? "ready" : ready.length ? "partial" : "idle";
    return { state, total: entries.length, covered: ready.length, decisions,
      space: jobs[0].data.embeddingSpace, pairs: findings, groups: clusters(findings),
      needsDecision: decisions && assessments.some(a => !a.row && !a.stale) };
  });
}
