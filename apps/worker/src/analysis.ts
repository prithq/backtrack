import { resolveWriting } from "@backtrack/database/communication";
import { communicationPrefix, replayWriting } from "@backtrack/intelligence";
import { env } from "@backtrack/config";
import { dailyAnalysisUsage, reservationTokens, lockWorkspace, resolveAI, prisma, type Prisma } from "@backtrack/database";
import {
  gateSamples, syntheticGate, resolveJob, offline, analyzerVersion, dimensions, fake, Failure, fingerprint, fixtures, hosted, previewTask,
  infer, settleUsage, promptVersion, type Operation, type Provider
} from "@backtrack/intelligence";
import type { JobPayloadMap } from "@backtrack/queue";

export const analysisEvent = "analysis.synthetic.requested";
type Scope = { organizationId: string; repositoryId: string };
type Revision = keyof typeof fixtures;
type Tx = Prisma.TransactionClient;
// The preview has one fixed resource type and ID per repository.
const source = "synthetic-preview";
const representation = "preview-text/v1";

async function configured(tx: Tx, scope: Scope, operation: Operation, revision: Revision, injected?: Provider) {
  const { organizationId, repositoryId } = scope;
  const synthetic = env.AI_PROVIDER === "fake";
  const settings = synthetic ? null : await resolveAI(tx, organizationId, operation);
  if (!synthetic && !settings) return;
  if (synthetic && await tx.workspaceAI.count({ where: { organizationId } })) return;
  const provider = settings
    ? hosted(settings.selection.provider, settings.key, { [operation]: settings.selection.model })
    : injected ?? fake;
  const model = provider.models[operation];
  if (!model || (synthetic && provider.name !== "fake")) return;
  const embeddingSpace = operation === "embed" ? JSON.stringify({
    provider: provider.name, model, modelRevision: env.AI_EMBEDDING_REVISION,
    dimensions, normalization: "none", representation,
    documentTask: "default", queryTask: "default"
  }) : null;
  const content = { organizationId, repositoryId, source, revision, fingerprint: fingerprint(fixtures[revision]) };
  const data = {
    ...content, operation, analyzerVersion, promptVersion, provider: provider.name, model,
    dimensions: operation === "embed" ? dimensions : null, embeddingSpace,
    configurationRevision: settings?.revision ?? 0, operatingMode: settings?.mode ?? "fake"
  };
  const dedupeKey = fingerprint(JSON.stringify([data, settings?.managedRevision ?? 0]));
  const managedRevision = settings?.managedRevision || null;
  // Only completed vectors can cross execution revisions. Keep the original
  // request key for admission, reservations and stale delivery checks.
  const completed: Prisma.AnalysisWhereInput = operation === "embed"
    ? { ...content, operation, embeddingSpace, dimensions, status: "SUCCEEDED" }
    : { ...data, dedupeKey, status: "SUCCEEDED" };
  return { data, completed, managedRevision, dedupeKey, provider, requests: settings?.requests ?? env.AI_DAILY_REQUESTS,
    tokens: settings?.tokens ?? env.AI_DAILY_TOKENS };
}

function schedule(tx: Tx, analysisId: string, attempt: number) {
  return tx.outboxEvent.create({ data: {
    eventType: analysisEvent, dedupeKey: `analysis-${analysisId}-${attempt}`,
    payload: { analysisId, attempt },
    availableAt: new Date(Date.now() + (attempt === 1 ? 0 : 1000 * 2 ** attempt))
  }});
}

const verifiedInstallation = { status: "ACTIVE", verifiedAt: { not: null }, deletedAt: null } satisfies Prisma.GitHubInstallationWhereInput;

function hasVerifiedInstallation(tx: Tx, { organizationId, repositoryId }: Scope) {
  return tx.repository.count({
    where: {
      id: repositoryId, organizationId,
      installation: verifiedInstallation
    }
  });
}

// Internal fixture entry point only. No caller-provided text crosses this boundary.
export async function requestSynthetic(scope: Scope, revision: Revision, operation: Operation) {
  return prisma.$transaction(async tx => {
    await lockWorkspace(tx, scope.organizationId);
    // Reject quarantined projects here. The composite foreign key still rejects
    // an absent repository or one belonging to a different workspace on insert.
    if (await tx.repository.count({
      where: { id: scope.repositoryId, organizationId: scope.organizationId, NOT: { installation: verifiedInstallation } }
    })) throw new Error("Repository unavailable");
    const config = await configured(tx, scope, operation, revision);
    if (!config) throw new Error("AI disabled or capability unavailable");
    const { data, dedupeKey } = config;
    const target = { organizationId: data.organizationId, repositoryId: data.repositoryId, source };
    const newer = await tx.analysis.findFirst({ where: { ...target, revision: { gt: revision } } });
    if (newer) throw new Error("Superseded revision");
    if (operation === "embed") {
      const reusable = await tx.analysis.findFirst({ where: config.completed, orderBy: { id: "asc" } });
      if (reusable) return reusable;
    }
    const existing = await tx.analysis.findUnique({ where: { dedupeKey } });
    if (existing) return existing;
    await tx.analysis.updateMany({
      where: { ...target, revision: { lt: revision }, status: { in: ["PENDING", "RUNNING", "SUCCEEDED"] } },
      data: { status: "STALE" }
    });
    const row = await tx.analysis.create({ data: { ...data, dedupeKey, managedRevision: config.managedRevision } });
    await schedule(tx, row.id, 1);
    return row;
  });
}

export function readSynthetic(scope: Scope, revision: Revision, operation: Operation) {
  return prisma.$transaction(async tx => {
    await lockWorkspace(tx, scope.organizationId);
    if (!await hasVerifiedInstallation(tx, scope)) return null;
    const config = await configured(tx, scope, operation, revision);
    if (!config) return null;
    return tx.analysis.findFirst({ where: config.completed, orderBy: { id: "asc" } });
  });
}

const active = new Map<string, AbortController>();

export async function cancelSynthetic(scope: Scope, id: string) {
  const cancelled = await prisma.analysis.updateMany({
    where: { id, organizationId: scope.organizationId, repositoryId: scope.repositoryId,
      OR: [{ source }, { source: { startsWith: "maintenance/" } }], status: { in: ["PENDING", "RUNNING"] } },
    data: { status: "CANCELLED", completedAt: new Date() }
  });
  if (cancelled.count) active.get(id)?.abort();
  return cancelled;
}

// Budget the handoff from the last admission write to invocation separately
// from the provider deadline and pool acquisition + settlement transaction.
const handoffMs = 5_000;
const settlementMs = 10_000;

async function databaseTime(tx: Tx) {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
  return row!.now;
}

// The lease is immutable while reserved. Only pre-upgrade reservations lack
// one. A transport retry is never proof that a leased attempt has stopped.
function expiredReservation(now: Date, transportRetry = false): Prisma.AnalysisUsageWhereInput {
  return {
    outcome: "reserved",
    OR: [
      { recoverAfter: { lte: now } },
      { recoverAfter: null, ...(transportRetry ? {} : { createdAt: { lt: new Date(now.getTime() - 50_000) } }) }
    ]
  };
}

async function interruptAttempt(tx: Tx, analysisId: string, attempt: number) {
  // Take locks in completion order. Never overwrite cancelled or stale status.
  await tx.analysis.updateMany({
    where: { id: analysisId, status: "RUNNING", attempts: attempt },
    data: { status: "FAILED", failure: "unknown", completedAt: new Date() }
  });
  await tx.analysisUsage.updateMany({
    where: { analysisId, attempt, outcome: "reserved" }, data: { outcome: "unknown" }
  });
}

// Also handles lost deliveries. A later real settlement can replace unknown
// usage, but cannot publish a result after the status fence.
export async function reconcileAnalysisUsage() {
  const expired = await prisma.analysisUsage.findMany({
    where: expiredReservation(await databaseTime(prisma)),
    select: { analysisId: true, attempt: true }, orderBy: { createdAt: "asc" }, take: 25
  });
  for (const { analysisId, attempt } of expired)
    await prisma.$transaction(tx => interruptAttempt(tx, analysisId, attempt));
}

async function reserve(
  { analysisId: id, attempt }: JobPayloadMap["analyze"],
  injected: Provider | undefined,
  transportRetry: boolean
) {
  return prisma.$transaction(async tx => {
    const owner = await tx.analysis.findUnique({ where: { id }, select: { organizationId: true } });
    if (owner) await lockWorkspace(tx, owner.organizationId);
    // Reconcile interrupted attempts even if the repository was deleted.
    if (await tx.analysisUsage.findFirst({
      where: { analysisId: id, attempt, ...expiredReservation(await databaseTime(tx), transportRetry) }
    })) {
      await interruptAttempt(tx, id, attempt);
      return;
    }
    if (!owner) return;
    const row = await tx.analysis.findUnique({ where: { id } });
    if (!row) return;
    const { organizationId, repositoryId, operation, model } = row;
    if (row.status !== "PENDING" || row.attempts !== attempt - 1) return;
    const pending = { id, status: "PENDING" as const, attempts: attempt - 1 };
    const fail = async (failure: string) => {
      await tx.analysis.updateMany({ where: pending,
        data: { status: "FAILED", failure, completedAt: new Date() } });
    };
    if (!await hasVerifiedInstallation(tx, row)) return fail("configuration");
    const revision = row.revision;
    if ((revision !== 1 && revision !== 2) ||
        (operation !== "embed" && operation !== "generate" && operation !== "decide"))
      return fail("configuration");
    const maintenance = row.source.startsWith("maintenance/");
    const gate = row.source.startsWith("maintenance/gate/");
    const profile = gate ? await tx.repository.findFirst({ where: { id:repositoryId, organizationId },
      select:{gateRequireEnvironment:true} }) : null;
    const writing = row.source.startsWith(communicationPrefix) ? await resolveWriting(tx,row) : undefined;
    if (row.source.startsWith(communicationPrefix) && !writing) return fail("configuration");
    const job = writing ?? (gate ? gateSamples(row,profile?.gateRequireEnvironment ?? false).find(j=>j.data.source===row.source) : maintenance ? resolveJob(row, env.AI_EMBEDDING_REVISION, row.source) : undefined);
    if (maintenance && (!job || (operation === "decide" && env.SEMANTIC_DECISIONS === "off") || env.AI_PROVIDER !== "fake" ||
      !Object.entries(job.data).every(([key, value]) => row[key as keyof typeof row] === value) ||
      await tx.workspaceAI.count({ where: { organizationId } }) ||
      !await tx.repository.count({ where: { id: repositoryId, organizationId, isActive: true,
        fullName: "fixture-org/fixture-repo", installation: { status: "ACTIVE" }, isArchived: false, availability: "AVAILABLE" } }))) return fail("configuration");
    const config = job ? { provider: writing ? (injected?.name === "fake" ? injected : writing.provider) : gate ? syntheticGate : offline, managedRevision: null, dedupeKey: job.data.dedupeKey,
      requests: env.AI_DAILY_REQUESTS, tokens: env.AI_DAILY_TOKENS }
      : await configured(tx, row, operation, revision, injected);
    if (!config || config.dedupeKey !== row.dedupeKey) return fail("configuration");
    const { provider } = config;

    const spent = await dailyAnalysisUsage(tx, organizationId);
    const chargedTokens = reservationTokens(operation);
    if (spent._count >= config.requests ||
        (spent._sum.chargedTokens ?? 0) + chargedTokens > config.tokens)
      return fail("budget");

    const claim = await tx.analysis.updateMany({ where: pending,
      data: { status: "RUNNING", attempts: attempt, failure: null } });
    if (!claim.count) return;
    const usage = await tx.analysisUsage.create({ data: {
      analysisId: id, organizationId, repositoryId, provider: provider.name,
      configurationRevision: row.configurationRevision, managedRevision: config.managedRevision,
      operatingMode: row.operatingMode,
      model, operation, attempt, chargedTokens, outcome: "reserved"
    }});
    // createdAt can precede an insert lock wait. Sample PostgreSQL wall time
    // after the insert and publish the deadline atomically with the claim.
    const timeoutMs = env.AI_TIMEOUT_MS;
    const handoffStarted = performance.now();
    const now = await databaseTime(tx);
    const recoverAfter = new Date(now.getTime() + handoffMs + timeoutMs + settlementMs);
    await tx.analysisUsage.update({ where: { id: usage.id }, data: { recoverAfter } });
    return { usage, provider, timeoutMs, handoffStarted, writing: writing ? row : null, request: {
      validateWriting: writing ? (value: unknown) => replayWriting(writing.snapshot,value) : undefined,
      task: job && "task" in job ? job.task : operation === "decide" ? previewTask(fixtures[revision], String(revision)) : undefined,
      operation: operation as Operation, text: job?.text ?? fixtures[revision],
      source: row.source + "@" + revision, maxOutput: env.AI_MAX_OUTPUT_TOKENS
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
  { provider, signal, transportRetry = false }: ProcessingOptions = {}
) {
  const admission = await reserve(payload, provider, transportRetry);
  // Do not start a call on a delayed commit acknowledgement. Leave uncertain
  // admission to the same bounded recovery path as a lost worker.
  if (!admission || performance.now() - admission.handoffStarted >= handoffMs) return;
  const { usage, request } = admission;
  const { analysisId: id, attempt } = payload;
  const controller = new AbortController();
  active.set(id, controller);
  const abort = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  let result: Awaited<ReturnType<typeof infer>> | undefined;
  let failure: Failure | undefined;
  try {
    result = await infer(admission.provider, request, admission.timeoutMs, env.AI_MAX_INPUT_BYTES, abort);
  } catch (error) {
    failure = error instanceof Failure ? error : new Failure("provider");
  } finally {
    active.delete(id);
  }
  const settlement = settleUsage(usage.chargedTokens, result?.usage ?? failure?.usage);
  const resolvedModel = result?.resolvedModel ?? failure?.resolvedModel ?? null;
  const category = failure?.category;
  const retry = !admission.writing && category === "transient" && attempt <= env.AI_MAX_RETRIES;
  await prisma.$transaction(async tx => {
    let stale = false;
    if (admission.writing && result?.writing) {
      await lockWorkspace(tx, admission.writing.organizationId);
      stale = !await resolveWriting(tx, admission.writing);
    }
    const changed = await tx.analysis.updateMany({
      where: { id, status: "RUNNING", attempts: attempt },
      data: {
        status: stale ? "STALE" : retry ? "PENDING" : category === "cancelled" ? "CANCELLED" : category ? "FAILED" : "SUCCEEDED",
        resolvedModel, failure: category, completedAt: retry ? null : new Date(),
        decision: result?.decision, embedding: result?.embedding, finding: stale ? undefined : result?.writing ?? result?.finding
      }
    });
    await tx.analysisUsage.update({
      where: { id: usage.id },
      data: { ...settlement, recoverAfter: null, resolvedModel, outcome: category ?? "success" }
    });
    if (retry && changed.count) await schedule(tx, id, attempt + 1);
  });
}
