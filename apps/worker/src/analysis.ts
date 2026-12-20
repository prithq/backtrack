import { env } from "@backtrack/config";
import { prisma, type Prisma } from "@backtrack/database";
import {
  analyzerVersion, dimensions, fake, Failure, fingerprint, fixtures, gemini,
  infer, promptVersion, type Operation, type Provider
} from "@backtrack/intelligence";
import type { JobPayloadMap } from "@backtrack/queue";

export const analysisEvent = "analysis.synthetic.requested";
type Scope = { organizationId: string; repositoryId: string };
type Revision = keyof typeof fixtures;
type Tx = Prisma.TransactionClient;
const source = "synthetic-preview";

function configured(): Provider | undefined {
  if (env.AI_PROVIDER === "fake") return fake;
  if (env.AI_PROVIDER === "gemini" && env.AI_GOOGLE_API_KEY)
    return gemini(env.AI_GOOGLE_API_KEY, {
      embed: env.AI_EMBEDDING_MODEL, generate: env.AI_GENERATION_MODEL
    });
}

function identity(provider: Provider, operation: Operation, revision: Revision) {
  return {
    source, revision, operation, analyzerVersion, promptVersion,
    fingerprint: fingerprint(fixtures[revision]),
    provider: provider.name, model: provider.models[operation],
    dimensions: operation === "embed" ? dimensions : null
  };
}

// Serialize admission only. Never hold a database connection during inference.
async function lockWorkspace(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${id}, 15))`;
}

function schedule(tx: Tx, analysisId: string, attempt: number) {
  return tx.outboxEvent.create({ data: {
    eventType: analysisEvent, dedupeKey: `analysis-${analysisId}-${attempt}`,
    payload: { analysisId, attempt },
    availableAt: new Date(Date.now() + (attempt === 1 ? 0 : 1000 * 2 ** attempt))
  }});
}

// Internal fixture entry point only. No caller-provided text crosses this boundary.
export async function requestSynthetic(scope: Scope, revision: Revision, operation: Operation) {
  const provider = configured();
  if (!provider) throw new Error("AI disabled");
  const data = { organizationId: scope.organizationId, repositoryId: scope.repositoryId,
    ...identity(provider, operation, revision) };
  const dedupeKey = fingerprint(JSON.stringify(data));
  return prisma.$transaction(async tx => {
    await lockWorkspace(tx, data.organizationId);
    const target = { organizationId: data.organizationId, repositoryId: data.repositoryId, source };
    const newer = await tx.analysis.findFirst({ where: { ...target, revision: { gt: revision } } });
    if (newer) throw new Error("Superseded revision");
    const existing = await tx.analysis.findUnique({ where: { dedupeKey } });
    if (existing) return existing;
    await tx.analysis.updateMany({
      where: { ...target, revision: { lt: revision }, status: { in: ["PENDING", "RUNNING", "SUCCEEDED"] } },
      data: { status: "STALE" }
    });
    const row = await tx.analysis.create({ data: { ...data, dedupeKey } });
    await schedule(tx, row.id, 1);
    return row;
  });
}

export function readSynthetic(scope: Scope, revision: Revision, operation: Operation) {
  const provider = configured();
  if (!provider) return null;
  return prisma.analysis.findFirst({ where: {
    organizationId: scope.organizationId, repositoryId: scope.repositoryId,
    ...identity(provider, operation, revision), status: "SUCCEEDED"
  }});
}

const active = new Map<string, AbortController>();

export async function cancelSynthetic(scope: Scope, id: string) {
  const cancelled = await prisma.analysis.updateMany({
    where: { id, organizationId: scope.organizationId, repositoryId: scope.repositoryId,
      source, status: { in: ["PENDING", "RUNNING"] } },
    data: { status: "CANCELLED", completedAt: new Date() }
  });
  if (cancelled.count) active.get(id)?.abort();
  return cancelled;
}

async function reserve(
  { analysisId: id, attempt }: JobPayloadMap["analyze"],
  provider: Provider | undefined,
  transportRetry: boolean
) {
  return prisma.$transaction(async tx => {
    const owner = await tx.analysis.findUnique({ where: { id }, select: { organizationId: true } });
    if (!owner) return;
    await lockWorkspace(tx, owner.organizationId);
    const row = await tx.analysis.findUnique({ where: { id } });
    if (!row) return;
    const { organizationId, repositoryId, operation, model } = row;
    // A stalled delivery may have reached the provider. Keep its reservation.
    if (row.status === "RUNNING" && row.attempts === attempt &&
        (transportRetry || Date.now() - row.updatedAt.getTime() > 30000)) {
      const changed = await tx.analysis.updateMany({
        where: { id, status: "RUNNING", attempts: attempt },
        data: { status: "FAILED", failure: "unknown", completedAt: new Date() }
      });
      if (changed.count) await tx.analysisUsage.updateMany({
        where: { analysisId: id, attempt, outcome: "reserved" }, data: { outcome: "unknown" }
      });
      return;
    }
    if (row.status !== "PENDING" || row.attempts !== attempt - 1) return;
    const pending = { id, status: "PENDING" as const, attempts: attempt - 1 };
    const fail = async (failure: string) => {
      await tx.analysis.updateMany({ where: pending,
        data: { status: "FAILED", failure, completedAt: new Date() } });
    };
    const revision = row.revision;
    if (!provider || (revision !== 1 && revision !== 2) ||
        (operation !== "embed" && operation !== "generate") ||
        row.dedupeKey !== fingerprint(JSON.stringify({
          organizationId, repositoryId, ...identity(provider, operation, revision)
        }))) return fail("configuration");

    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    const spent = await tx.analysisUsage.aggregate({
      where: { organizationId, createdAt: { gte: day } },
      _count: true, _sum: { chargedTokens: true }
    });
    // Byte allowance plus schema/system overhead and the full output cap.
    const chargedTokens = env.AI_MAX_INPUT_BYTES +
      (operation === "generate" ? 2048 + env.AI_MAX_OUTPUT_TOKENS : 0);
    if (spent._count >= env.AI_DAILY_REQUESTS ||
        (spent._sum.chargedTokens ?? 0) + chargedTokens > env.AI_DAILY_TOKENS)
      return fail("budget");

    const claim = await tx.analysis.updateMany({ where: pending,
      data: { status: "RUNNING", attempts: attempt, failure: null } });
    if (!claim.count) return;
    const usage = await tx.analysisUsage.create({ data: {
      analysisId: id, organizationId, repositoryId, provider: provider.name,
      model, operation, attempt, chargedTokens, outcome: "reserved"
    }});
    return { usage, provider, request: {
      operation: operation as Operation, text: fixtures[revision],
      source: source + "@" + revision, maxOutput: env.AI_MAX_OUTPUT_TOKENS
    }};
  });
}

interface ProcessingOptions {
  provider?: Provider;
  signal?: AbortSignal;
  transportRetry?: boolean;
}

export async function processAnalysis(
  payload: JobPayloadMap["analyze"],
  { provider = configured(), signal, transportRetry = false }: ProcessingOptions = {}
) {
  const admission = await reserve(payload, provider, transportRetry);
  if (!admission) return;
  const { usage, request } = admission;
  const { analysisId: id, attempt } = payload;
  const controller = new AbortController();
  active.set(id, controller);
  const abort = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  let result: Awaited<ReturnType<typeof infer>> | undefined;
  let failure: Failure | undefined;
  try {
    result = await infer(admission.provider, request, env.AI_TIMEOUT_MS, env.AI_MAX_INPUT_BYTES, abort);
  } catch (error) {
    failure = error instanceof Failure ? error : new Failure("provider");
  } finally {
    active.delete(id);
  }
  const { input, output } = result?.usage ?? failure?.usage ?? {};
  const category = failure?.category;
  const retry = category === "transient" && attempt <= env.AI_MAX_RETRIES;
  await prisma.$transaction(async tx => {
    const changed = await tx.analysis.updateMany({
      where: { id, status: "RUNNING", attempts: attempt },
      data: {
        status: retry ? "PENDING" : category === "cancelled" ? "CANCELLED" : category ? "FAILED" : "SUCCEEDED",
        failure: category, completedAt: retry ? null : new Date(),
        embedding: result?.embedding, finding: result?.finding
      }
    });
    await tx.analysisUsage.update({
      where: { id: usage.id },
      data: { inputTokens: input, outputTokens: output, outcome: category ?? "success",
        chargedTokens: input != null && output != null ? input + output :
          Math.max(usage.chargedTokens, (input ?? 0) + (output ?? 0)) }
    });
    if (retry && changed.count) await schedule(tx, id, attempt + 1);
  });
}
