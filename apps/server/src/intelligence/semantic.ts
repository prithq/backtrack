import { ApiError } from "../errors.js";
import { parseMemberRoles } from "../auth/workspace.js";
import { env } from "@backtrack/config";
import { dailyAnalysisUsage, reservationTokens, lockWorkspace, prisma, type Prisma } from "@backtrack/database";
import { documents, fingerprint, clusters, comparison, candidates, cosine, type Scope } from "@backtrack/intelligence";

type Tx = Prisma.TransactionClient;
type Job = ReturnType<typeof comparison> | ReturnType<typeof documents>[number];

async function budgetSnapshot(tx: Tx, organizationId: string) {
  const totals = await dailyAnalysisUsage(tx, organizationId);
  const requests = totals._count;
  const tokens = totals._sum.chargedTokens ?? 0;
  const fits = (operation: "embed" | "decide") => requests < env.AI_DAILY_REQUESTS &&
    tokens + reservationTokens(operation) <= env.AI_DAILY_TOKENS;
  return { requests, tokens, requestLimit: env.AI_DAILY_REQUESTS, tokenLimit: env.AI_DAILY_TOKENS,
    embeddingAvailable: fits("embed"), decisionAvailable: fits("decide") };
}

async function load(tx: Tx, scope: Scope, jobs: Job[], admit: boolean) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const rows = await tx.analysis.findMany({ where: { ...scope,
    dedupeKey: { in: jobs.map(job => job.data.dedupeKey) } }, take: jobs.length });
  const results = [];
  for (const job of jobs) {
    const { data } = job;
    let row = rows.find(r => r.dedupeKey === data.dedupeKey);
    // Budget refusal happens before reservation. A new UTC day permits
    // explicit re-admission with a fresh outbox ID, never an uncertain retry.
    const retryBudget = row?.status === "FAILED" && row.failure === "budget" &&
        row.attempts === 0 && row.completedAt !== null && row.completedAt < today;
    if (admit && retryBudget && row) {
      await tx.analysis.update({ where: { id: row.id }, data: { dedupeKey: "expired-" + row.id } });
      row = undefined;
    }
    if (!row && admit) {
      row = await tx.analysis.create({ data });
      await tx.outboxEvent.create({ data: { eventType: "analysis.synthetic.requested",
        dedupeKey: "analysis-" + row.id + "-1", payload: { analysisId: row.id, attempt: 1 } } });
    }
    const valid = row && Object.entries(data).every(([key, value]) => row![key as keyof typeof row] === value);
    results.push({ job, eligible: !row || (!admit && retryBudget), row: valid ? row : undefined, stale: !!row && (!valid || row.status === "STALE") });
  }
  return results;
}

type Review = { id: string; action: "confirm" | "reject" | "dismiss"; reviewerId: string };
type Intent = "read" | "budget" | "analyze" | "classify" | Review;
export function maintenance({ organizationId, repositoryId }: Scope, intent: Intent = "read", memberId?: string) {
  const scope = { organizationId, repositoryId };
  return prisma.$transaction(async tx => {
    if (memberId) {
      const [member] = await tx.$queryRaw<{role:string}[]>`SELECT role FROM member WHERE id = ${memberId}
        AND "organizationId" = ${organizationId} FOR SHARE`;
      if (!member || !parseMemberRoles(member.role).some(role => role === "owner" || role === "admin"))
        throw new ApiError(403,"FORBIDDEN","Administrator access required.");
    }
    await lockWorkspace(tx, organizationId);
    const repository = await tx.repository.findFirst({ where: { id: repositoryId, organizationId,
      fullName: "fixture-org/fixture-repo", installation: { status: "ACTIVE" },
      availability: "AVAILABLE", isActive: true, isArchived: false }, select: { id: true } });
    if (!repository) return { state: "unavailable" };
    const settings = await tx.workspaceAI.findUnique({ where: { organizationId },
      select: { consentAt: true, configuration: true } });
    if (env.AI_PROVIDER === "disabled" || (settings && !settings.consentAt)) return { state: "disabled" };
    if (env.AI_PROVIDER !== "fake" || settings) {
      const config = settings?.configuration as { capabilities?: { embed?: unknown } } | undefined;
      return { state: config?.capabilities?.embed ? "unavailable" : "embeddings" };
    }
    const jobs = documents(scope, env.AI_EMBEDDING_REVISION);
    const entries = await load(tx, scope, jobs, intent === "analyze");
    const ready = entries.flatMap(({ row, job }) => row?.status === "SUCCEEDED" &&
      Number.isFinite(cosine(row.embedding, row.embedding)) ? [{ item: job.item, embedding: row.embedding }] : []);
    const pairs = candidates(ready);
    const decisions = env.SEMANTIC_DECISIONS === "on";
    const comparisons = pairs.map(({ left, right }) => comparison(scope, env.AI_EMBEDDING_REVISION, left, right));
    const assessments = decisions && comparisons.length ? await load(tx, scope, comparisons, intent === "classify") : [];
    const all = [...entries, ...assessments];
    const results = pairs.map((pair, i) => {
      const row = assessments[i]?.row;
      const decision = row?.status === "SUCCEEDED" ? row.decision as Prisma.JsonObject : null;
      const answer = (decision?.answers as Prisma.JsonObject[] | undefined)?.[0];
      return { ...pair, id: fingerprint(comparisons[i].data.dedupeKey + (decision ? "classified" : "similarity")), decision,
        outcome: decision ? String(answer?.answer ?? "insufficient") : "similarity",
        analyzed: row?.completedAt ?? null };
    });
    if (typeof intent === "object") {
      const review = intent;
      const current = results.find(r => r.id === review.id);
      if (!current) throw new ApiError(409, "STALE_STATE", "Reload the comparison before reviewing.");
      const key = { ...scope, recommendation: current.id };
      const update = { action: review.action, reviewerId: review.reviewerId };
      await tx.relationshipReview.upsert({ where: { organizationId_repositoryId_recommendation: key },
        create: { ...key, ...update, sources: [current.left, current.right].map(({kind, number, revision}) =>
          ({kind, number, revision})), outcome: current.outcome }, update });
    }
    const reviews = await tx.relationshipReview.findMany({ where: { ...scope,
      recommendation: { in: results.map(r => r.id) } }, take: 12 });
    const findings = results.map(r => ({ ...r, feedback: reviews.find(v => v.recommendation === r.id)?.action }));
    const pending = (e: (typeof all)[number]) => e.row?.status === "PENDING" || e.row?.status === "RUNNING";
    const state = all.some(e => e.stale) ? "stale"
      : all.some(e => e.row?.failure === "budget") ? "budget"
      : all.some(e => e.row?.status === "CANCELLED") ? "cancelled"
      : all.some(e => e.row?.status === "FAILED") ? "failed"
      : all.some(pending) ? "pending"
      : ready.length === entries.length ? "ready" : ready.length ? "partial" : "idle";
    return { state, total: entries.length, covered: ready.length, decisions,
      updated: entries.reduce<Date | null>((last, {row}) =>
        row?.status === "SUCCEEDED" && row.completedAt && (!last || row.completedAt > last) ? row.completedAt : last, null),
      space: jobs[0].data.embeddingSpace, pairs: findings, groups: clusters(findings.filter(r => r.feedback !== "reject" && r.feedback !== "dismiss")),
      budget: intent === "budget" ? await budgetSnapshot(tx, organizationId) : undefined,
      embeddingPending: entries.some(pending), decisionPending: assessments.some(pending),
      needsEmbedding: entries.some(e => e.eligible),
      needsDecision: decisions && assessments.some(a => a.eligible) };
  });
}
