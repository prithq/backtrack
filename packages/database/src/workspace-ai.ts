import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "@backtrack/config";
import {
  compatible, configuration, operations, providers, type AISettings,
  type ChangeAI, type Configuration, type Hosted, type Operation, type Selection
} from "@backtrack/shared";
import type { Prisma } from "./generated/prisma/client.js";
import { prisma } from "./client.js";

type Tx = Prisma.TransactionClient;
type Vault = Partial<Record<Operation, { provider: Hosted; sealed: string }>>;
export class SettingsError extends Error {}

export async function lockWorkspace(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${id}, 15))`;
}

function encryptionKey() {
  const encoded = env.AI_ENCRYPTION_KEY;
  if (!encoded) return;
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length === 32 && bytes.toString("base64") === encoded) return bytes;
}

const aad = (id: string, slot: Operation, provider: Hosted) =>
  Buffer.from(JSON.stringify(["workspace-ai/v1", id, slot, provider]));

function seal(id: string, slot: Operation, provider: Hosted, secret: string) {
  const key = encryptionKey();
  if (!key) throw new SettingsError("Credential storage is unavailable.");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aad(id, slot, provider));
  return Buffer.concat([nonce, cipher.update(secret, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64");
}

function unlock(id: string, slot: Operation, vault: Vault, provider: Hosted) {
  const entry = vault[slot];
  const key = encryptionKey();
  if (!key || !entry || entry.provider !== provider) return;
  try {
    const bytes = Buffer.from(entry.sealed, "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(aad(id, slot, provider));
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString("utf8");
  } catch {
    return undefined;
  }
}

const enabled = () => env.AI_PROVIDER === "workspace" || env.AI_PROVIDER === "gemini";
const limits = () => ({ requests: env.AI_DAILY_REQUESTS, tokens: env.AI_DAILY_TOKENS });
const managedKey = (provider: Hosted) => ({
  gemini: env.AI_GOOGLE_API_KEY, openai: env.AI_OPENAI_API_KEY,
  anthropic: env.AI_ANTHROPIC_API_KEY, openrouter: env.AI_OPENROUTER_API_KEY, jev: env.AI_JEV_API_KEY
})[provider];

function managedSlots(): Configuration["capabilities"] {
  const slots: Configuration["capabilities"] = {};
  if (!enabled()) return slots;
  const settings = {
    embed: env.AI_MANAGED_EMBED, decide: env.AI_MANAGED_DECIDE, generate: env.AI_MANAGED_GENERATE
  };
  for (const op of operations) {
    const spec = settings[op] ?? (env.AI_PROVIDER === "gemini"
      ? "gemini:" + (op === "embed" ? env.AI_EMBEDDING_MODEL : env.AI_GENERATION_MODEL) : "");
    const [name, model, extra] = spec.split(":");
    const provider = providers.find(p => p === name);
    if (!provider || !managedKey(provider) || extra !== undefined || !model) continue;
    const selection = { provider, model, credential: null };
    if (compatible(op, selection)) slots[op] = selection;
  }
  return slots;
}

function credential(id: string, op: Operation, config: Configuration, vault: Vault, s: Selection) {
  if (!enabled() || !config.consent || !compatible(op, s)) return;
  if (config.mode === "byok" && s.credential) return unlock(id, s.credential, vault, s.provider);
  const managed = managedSlots()[op];
  if (config.mode === "managed" && s.credential === null &&
      managed?.model === s.model && managed.provider === s.provider) return managedKey(s.provider);
}

export async function resolveAI(tx: Tx, organizationId: string, op: Operation) {
  const row = await tx.workspaceAI.findUnique({ where: { organizationId } });
  if (!row || !row.consentAt) return;
  const config = configuration.parse(row.configuration);
  const s = config.capabilities[op];
  if (!s) return;
  const key = credential(organizationId, op, config, row.vault as Vault, s);
  if (!key) return;
  return {
    selection: s, key, mode: config.mode, revision: row.revision,
    managedRevision: config.mode === "managed" ? env.AI_MANAGED_REVISION : 0,
    requests: Math.min(config.requests, limits().requests),
    tokens: Math.min(config.tokens, limits().tokens)
  };
}

// Include outstanding reservations and conservative charges in every budget view.
export function dailyAnalysisUsage(tx: Tx, organizationId: string) {
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  return tx.analysisUsage.aggregate({
    where: { organizationId, createdAt: { gte: day } }, _count: true,
    _sum: { inputTokens: true, outputTokens: true, chargedTokens: true }
  });
}

export function reservationTokens(operation: Operation) {
  // Byte allowance plus schema/system overhead and the full output cap.
  return env.AI_MAX_INPUT_BYTES + (operation === "embed" ? 0 : 2048 + env.AI_MAX_OUTPUT_TOKENS);
}

export async function readAI(organizationId: string): Promise<AISettings> {
  const row = await prisma.workspaceAI.findUnique({ where: { organizationId } });
  const vault = (row?.vault ?? {}) as Vault;
  const config = row ? configuration.parse(row.configuration) : {
    mode: "disabled" as const, consent: false, capabilities: {} as Configuration["capabilities"], ...limits()
  };
  const totals = await dailyAnalysisUsage(prisma, organizationId);
  const measured = (totals._sum.inputTokens ?? 0) + (totals._sum.outputTokens ?? 0);
  const credentials: AISettings["credentials"] = {};
  let unavailable = false;
  for (const op of operations) {
    if (vault[op]) credentials[op] = vault[op].provider;
    const s = config.capabilities[op];
    if (s && !credential(organizationId, op, config, vault, s)) unavailable = true;
  }
  return {
    ...config, revision: row?.revision ?? 0, credentials, managed: managedSlots(),
    available: enabled(), storage: enabled() && !!encryptionKey(), ceilings: limits(),
    status: config.mode === "disabled" ? "disabled" : unavailable ? "unavailable" : "unverified",
    usage: { requests: totals._count, measured, estimated: (totals._sum.chargedTokens ?? 0) - measured }
  };
}

export async function saveAI(tx: Tx, organizationId: string, input: ChangeAI) {
  await lockWorkspace(tx, organizationId);
  const old = await tx.workspaceAI.findUnique({ where: { organizationId } });
  const { keys, revision, ...config } = input;
  if ((old?.revision ?? 0) !== revision) throw new SettingsError("Configuration changed. Reload before saving.");
  const vault = (old?.vault ?? {}) as Vault;
  for (const slot of operations) {
    const update = keys[slot];
    if (update === null) delete vault[slot];
    else if (update) {
      if (config.mode !== "byok" || !enabled()) throw new SettingsError("Key storage is unavailable.");
      vault[slot] = { provider: update.provider, sealed: seal(organizationId, slot, update.provider, update.secret) };
    }
  }
  const active = config.mode !== "disabled";
  if (config.requests > limits().requests || config.tokens > limits().tokens)
    throw new SettingsError("Daily limits exceed the deployment ceiling.");
  if (active !== config.consent || active !== !!Object.keys(config.capabilities).length)
    throw new SettingsError("Enable a capability and consent, or disable AI.");
  for (const op of operations) {
    const s = config.capabilities[op];
    if (s && !credential(organizationId, op, config, vault, s))
      throw new SettingsError("Check provider, model and key availability for each enabled capability.");
  }
  const data = { configuration: config, vault, revision: revision + 1,
    consentAt: active ? new Date() : null, validation: active ? "unverified" : "disabled" };
  await tx.workspaceAI.upsert({ where: { organizationId }, create: { organizationId, ...data }, update: data });
  await tx.analysis.updateMany({
    // Fence old executions even when their output space would be compatible.
    // Completed vectors are gated by current consent and space at read time.
    where: { organizationId, OR: [
      { status: { in: ["RUNNING", "PENDING"] } },
      { status: "SUCCEEDED", operation: { not: "embed" } }
    ] },
    data: { status: "STALE" }
  });
}
