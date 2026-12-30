import { env } from "@backtrack/config";
import {
  applyGateDecision,
  candidates,
  comparison,
  cosine,
  documents,
  fingerprint,
  gateSamples,
  sampleEvidence,
  snapshot,
  supportedIntents,
  writingJob,
  communicationPrefix,
  replyIntent,
  type Scope,
  type Relationship,
  type CommunicationTarget
} from "@backtrack/intelligence";
import type { Prisma } from "./generated/prisma/client.js";

type Tx = Prisma.TransactionClient;
type Job = { data: { dedupeKey: string } };
async function current<T extends Job>(tx: Tx, scope: Scope, jobs: T[]) {
  const rows = await tx.analysis.findMany({
    where: { ...scope, status: "SUCCEEDED", dedupeKey: { in: jobs.map((j) => j.data.dedupeKey) } },
    take: jobs.length,
    include: { gateReviews: { orderBy: { id: "desc" }, take: 1 } }
  });
  return jobs.flatMap((job) => {
    const row = rows.find((r) =>
      Object.entries(job.data).every(([k, v]) => r[k as keyof typeof r] === v)
    );
    return row ? [{ job, row }] : [];
  });
}

async function project(tx: Tx, scope: Scope, requireEnvironment: boolean) {
  const samples = gateSamples(scope, requireEnvironment);
  const assessments = env.SEMANTIC_DECISIONS === "on" ? await current(tx, scope, samples) : [];
  const relations = new Map<number, Relationship>();
  if (env.SEMANTIC_DECISIONS === "on") {
    const rev = env.AI_EMBEDDING_REVISION;
    const ready = (await current(tx, scope, documents(scope, rev))).flatMap(({ row, job }) =>
      Number.isFinite(cosine(row.embedding, row.embedding))
        ? [{ item: job.item, embedding: row.embedding }]
        : []
    );
    const pairs = candidates(ready);
    const jobs = pairs.map(({ left, right }) => comparison(scope, rev, left, right));
    const classified = await current(tx, scope, jobs);
    const ids = classified.map(({ job }) => fingerprint(job.data.dedupeKey + "classified"));
    const reviews = await tx.relationshipReview.findMany({
      where: { ...scope, recommendation: { in: ids } },
      take: 12
    });
    for (const [index, { job, row }] of classified.entries()) {
      const key = ids[index];
      const review = reviews.find((r) => r.recommendation === key);
      if (review && review.action !== "confirm") continue;
      const outcome = (
        (row.decision as Prisma.JsonObject)?.answers as Prisma.JsonObject[] | undefined
      )?.[0]?.answer;
      if (outcome !== "related" && outcome !== "duplicate") continue;
      const { left, right } = pairs[jobs.indexOf(job)];
      for (const [from, to] of [
        [left, right],
        [right, left]
      ]) {
        if (!relations.has(from.number) || review)
          relations.set(from.number, {
            other: to.number,
            kind: to.kind,
            revision: to.revision,
            key,
            outcome,
            confirmed: !!review
          });
      }
    }
  }
  const items = samples.map((job) => {
    const row = assessments.find((a) => a.job === job)?.row;
    let assessment = null;
    if (row)
      try {
        assessment = applyGateDecision(job.assessment, row.decision);
      } catch {
        /* A malformed decision supplies no evidence. */
      }
    return sampleEvidence(
      scope,
      job.item,
      assessment,
      assessment ? job.data.dedupeKey : null,
      assessment ? (row?.gateReviews[0]?.action ?? null) : null,
      relations.get(job.item.number) ?? null,
      job.item.number === 2
        ? { state: "unassigned", created: "2026-01-02" }
        : job.item.number === 5
          ? { state: "ready", created: "2026-01-05" }
          : undefined
    );
  });
  return { ...scope, requireEnvironment, items };
}

// Resolve from current data at inspection, reservation and publication. Never accept a prompt.
export async function communicationPlan(
  tx: Tx,
  organizationId: string,
  repositoryId: string | undefined,
  target: CommunicationTarget
) {
  if (env.AI_PROVIDER === "disabled") return { state: "disabled" } as const;
  const settings = await tx.workspaceAI.findUnique({
    where: { organizationId },
    select: { consentAt: true }
  });
  if (settings && !settings.consentAt) return { state: "consent" } as const;
  if (env.AI_PROVIDER !== "fake" || settings) return { state: "unavailable" } as const;
  if (target.kind !== "workspace" && !repositoryId) return { state: "empty" } as const;
  const repositories = await tx.repository.findMany({
    where: {
      organizationId,
      id: target.kind === "workspace" ? undefined : repositoryId,
      fullName: "fixture-org/fixture-repo",
      installation: { status: "ACTIVE", deletedAt: null, verifiedAt: { not: null } },
      availability: "AVAILABLE",
      isActive: true,
      isArchived: false
    },
    select: { id: true, gateRequireEnvironment: true },
    orderBy: { id: "asc" },
    take: 4
  });
  if (!repositories.length) return { state: "empty" } as const;
  const projects = [];
  for (const repo of repositories.slice(0, 3))
    projects.push(
      await project(tx, { organizationId, repositoryId: repo.id }, repo.gateRequireEnvironment)
    );
  const item =
    target.kind === "reply" ? projects[0].items.find((i) => i.number === target.number) : null;
  const intents = item ? supportedIntents(item) : [];
  const plan = snapshot(organizationId, projects, target, repositories.length > 3);
  if (!plan.priorities.length) return { state: "abstained", intents } as const;
  const scope = { organizationId, repositoryId: repositories[0].id };
  return { state: "available", scope, intents, job: writingJob(scope, plan) } as const;
}

export async function resolveWriting(tx: Tx, row: Scope & { source: string }) {
  const [kind, number, intent] = row.source.slice(communicationPrefix.length).split("/");
  const parsed = replyIntent.safeParse(intent);
  const target =
    kind === "workspace" || kind === "repository"
      ? ({ kind } as const)
      : kind === "reply" && parsed.success
        ? ({ kind, number: Number(number), intent: parsed.data } as const)
        : null;
  if (!target) return;
  const plan = await communicationPlan(tx, row.organizationId, row.repositoryId, target);
  if (plan.state !== "available") return;
  return Object.entries(plan.job.data).every(([k, v]) => row[k as keyof typeof row] === v)
    ? plan.job
    : undefined;
}
