import { ApiError } from "../errors.js";
import { parseMemberRoles } from "../auth/workspace.js";
import { env } from "@backtrack/config";
import { dailyAnalysisUsage, reservationTokens, lockWorkspace, prisma, type Prisma } from "@backtrack/database";
import { gateSamples, applyGateDecision, documents, fingerprint, clusters, comparison, candidates, cosine, type Scope, gateRelationships, type GateEmbedding, type GatePair } from "@backtrack/intelligence";

type Tx = Prisma.TransactionClient;
type Job = ReturnType<typeof import("@backtrack/intelligence").writingJob> | ReturnType<typeof gateSamples>[number] | ReturnType<typeof comparison> | ReturnType<typeof documents>[number];

async function budgetSnapshot(tx: Tx, organizationId: string) {
  const totals = await dailyAnalysisUsage(tx, organizationId);
  const requests = totals._count;
  const tokens = totals._sum.chargedTokens ?? 0;
  const fits = (operation: "embed" | "decide") => requests < env.AI_DAILY_REQUESTS &&
    tokens + reservationTokens(operation) <= env.AI_DAILY_TOKENS;
  return { requests, tokens, requestLimit: env.AI_DAILY_REQUESTS, tokenLimit: env.AI_DAILY_TOKENS,
    embeddingAvailable: fits("embed"), decisionAvailable: fits("decide") };
}

export async function load<T extends Job>(tx: Tx, scope: Scope, jobs: T[], admit: boolean) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const rows = await tx.analysis.findMany({ where: { ...scope,
    dedupeKey: { in: jobs.map(job => job.data.dedupeKey) } }, take: jobs.length });
  // The worker claims the attempt and inserts its reservation in one
  // transaction before calling the provider. Check the entire retained ledger,
  // including interrupted attempts and reservations from previous UTC days.
  const refused = rows.filter(row => row.status === "FAILED" && row.completedAt !== null &&
    row.attempts === 0 && row.managedRevision === null && row.resolvedModel === null &&
    !row.embedding.length && row.decision === null && row.finding === null &&
    (row.failure === "configuration" || (row.failure === "budget" && row.completedAt < today)));
  const reservations = refused.length ? await tx.analysisUsage.groupBy({
    by: ["analysisId"], where: { analysisId: { in: refused.map(row => row.id) } }
  }) : [];
  const reserved = new Set(reservations.map(r => r.analysisId));
  const results = [];
  for (const job of jobs) {
    const { data } = job;
    const existing = rows.find(r => r.dedupeKey === data.dedupeKey);
    const matches = existing && Object.entries(data).every(([key, value]) =>
      existing[key as keyof typeof existing] === value);
    const stale = !!existing && (!matches || existing.status === "STALE");
    const recoverable = !!existing && !stale && refused.includes(existing) && !reserved.has(existing.id);
    // Only a discarded, terminal execution can release its active key.
    // An interrupted call can also be stale. Require positive settlement
    // evidence and reject retries, extra reservations and unknown outcomes.
    let replacement = false;
    if (existing && matches && existing.status === "STALE" && existing.completedAt &&
        existing.failure === null && existing.finding === null && existing.decision === null &&
        !existing.embedding.length && existing.attempts === 1) {
      const ledger = await tx.analysisUsage.findMany({ where: { analysisId: existing.id }, take: 2 });
      const [usage] = ledger;
      replacement = ledger.length === 1 && usage.attempt === 1 && usage.outcome === "success" &&
        usage.recoverAfter === null && usage.organizationId === existing.organizationId &&
        usage.repositoryId === existing.repositoryId && usage.operation === existing.operation &&
        usage.provider === existing.provider && usage.model === existing.model &&
        usage.resolvedModel === existing.resolvedModel && usage.operatingMode === existing.operatingMode &&
        usage.configurationRevision === existing.configurationRevision &&
        usage.managedRevision === existing.managedRevision;
    }
    const eligible = !existing || recoverable || replacement;
    let row = stale ? undefined : existing;
    if (admit && eligible) {
      if (existing) {
        // Under the workspace lock, retire only the identity of this execution.
        // Old deliveries still target its terminal ID. Keep all provenance.
        await tx.analysis.update({
          where: { ...scope, id: existing.id, dedupeKey: data.dedupeKey, status: existing.status,
            failure: existing.failure, attempts: existing.attempts, completedAt: existing.completedAt },
          data: { dedupeKey: "retired-" + existing.id + "-" + existing.dedupeKey }
        });
      }
      row = await tx.analysis.create({ data });
      await tx.outboxEvent.create({ data: { eventType: "analysis.synthetic.requested",
        dedupeKey: "analysis-" + row.id + "-1", payload: { analysisId: row.id, attempt: 1 } } });
    }
    results.push({ job, row, stale: stale && !row, replacement, eligible: !admit && eligible,
      retryConfiguration: !admit && recoverable && existing?.failure === "configuration" });
  }
  return results;
}

type Review = { id: string; action: "confirm" | "reject" | "dismiss"; reviewerId: string };
type Gate = {gate:"review"; id:string; feedback:"accept"|"disagree"|"dismiss"; reviewerId:string} | { gate:"inspect" | "assess" } | { gate:"profile"; requireEnvironment:boolean };
type Intent = Gate | "read" | "budget" | "analyze" | "classify" | Review;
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
      fullName: "fixture-org/fixture-repo", installation: { status: "ACTIVE", deletedAt: null, verifiedAt: { not: null } },
      availability: "AVAILABLE", isActive: true, isArchived: false }, select: { id: true, gateRequireEnvironment:true } });
    if (!repository) return { state: "unavailable" };
    const settings = await tx.workspaceAI.findUnique({ where: { organizationId },
      select: { consentAt: true, configuration: true } });
    if (env.AI_PROVIDER === "disabled" || (settings && !settings.consentAt)) return { state: "disabled" };
    const gate = typeof intent === "object" && "gate" in intent ? intent : null;
    if (gate && (env.AI_PROVIDER !== "fake" || settings || env.SEMANTIC_DECISIONS !== "on"))
      return {state:"decisions"};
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
    if (typeof intent === "object" && "action" in intent) {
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
    if (gate) {
      // load() already fences tenant, fingerprint, revision and the entire embedding space.
      const older = await tx.analysis.groupBy({
        by:["source"], where:{...scope,operation:"embed",status:"SUCCEEDED",
          source:{in:jobs.map(j=>j.data.source)},dedupeKey:{notIn:jobs.map(j=>j.data.dedupeKey)}}
      });
      const coverage = entries.map(({job,stale}) => ({
        item:job.item,
        current:ready.some(r=>r.item===job.item),
        outdated:stale || older.some(r=>r.source===job.data.source)
      }));
      return readGate(tx,scope,gate,repository.gateRequireEnvironment,coverage,findings.map((f,i)=>{
        const entry=assessments[i];
        const status=entry?.row?.status;
        return {...f,outcome:entry?.stale ? "stale" :
          status==="PENDING" || status==="RUNNING" ? "pending" : f.outcome};
      }));
    }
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
      retryEmbedding: entries.some(e => e.retryConfiguration),
      retryDecision: assessments.some(e => e.retryConfiguration),
      needsEmbedding: entries.some(e => e.eligible),
      needsDecision: decisions && assessments.some(a => a.eligible) };
  });
}


async function readGate(
  tx: Tx,
  scope: Scope,
  gate: Gate,
  currentProfile: boolean,
  coverage: GateEmbedding[],
  findings: GatePair[]
) {
  const { organizationId, repositoryId } = scope;
  const requireEnvironment = gate.gate === "profile" ? gate.requireEnvironment : currentProfile;
  if (gate.gate === "profile")
    await tx.repository.update({
      where: { id: repositoryId, organizationId },
      data: { gateRequireEnvironment: requireEnvironment }
    });
  const budget = await budgetSnapshot(tx, organizationId);
  const samples = gateSamples(scope, requireEnvironment);
  const loaded = await load(tx, scope, samples, gate.gate === "assess" && budget.decisionAvailable);
  if (gate.gate === "review") {
    const target = loaded.find((e) => e.job.data.dedupeKey === gate.id);
    if (!target?.row || target.row.status !== "SUCCEEDED")
      throw new ApiError(409, "STALE_STATE", "Refresh the assessment before reviewing.");
    applyGateDecision(target.job.assessment, target.row.decision);
    await tx.gateReview.create({
      data: { analysisId: target.row.id, reviewerId: gate.reviewerId, action: gate.feedback }
    });
  }
  const reviews = await tx.analysis.findMany({
    where: { ...scope, id: { in: loaded.flatMap((e) => (e.row ? [e.row.id] : [])) } },
    select: { id: true, gateReviews: { orderBy: { id: "desc" }, take: 1 } }
  });
  const previous = await tx.analysis.groupBy({
    by: ["source"],
    where: {
      ...scope,
      status: "SUCCEEDED",
      source: { in: samples.map((s) => s.data.source) },
      dedupeKey: { notIn: samples.map((s) => s.data.dedupeKey) }
    }
  });
  const rows = loaded.map(({ job, row, stale, eligible }) => {
    let assessment = null;
    if (row?.status === "SUCCEEDED") {
      try {
        assessment = applyGateDecision(job.assessment, row.decision);
      } catch {
        stale = true;
      }
    }
    const review = assessment ? reviews.find((r) => r.id === row?.id)?.gateReviews[0] : undefined;
    return {
      source: job.item,
      assessment,
      ...gateRelationships(job.item,coverage,findings),
      feedback: review?.action,
      reviewedAt: review?.createdAt,
      id: assessment ? job.data.dedupeKey : null,
      completed: row?.completedAt,
      status:
        stale || (!row && previous.some((p) => p.source === job.data.source))
          ? "STALE"
          : (row?.status ?? "idle"),
      failure: row?.failure,
      eligible
    };
  });
  return { state: "samples", requireEnvironment, budget, rows };
}
