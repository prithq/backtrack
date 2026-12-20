import { z } from "zod";

export const operations = ["embed", "decide", "generate"] as const;
export type Operation = typeof operations[number];
export const providers = ["gemini", "openai", "anthropic", "openrouter", "jev"] as const;
export type Hosted = typeof providers[number];

const language = (model: string) => ({ decide: model, generate: model });
/** Presence means adapter support. Model examples do not imply account access. */
export const catalog: Record<Hosted, Partial<Record<Operation, string>>> = {
  gemini: { embed: "gemini-embedding-2", ...language("gemini-3.5-flash-lite") },
  openai: { embed: "text-embedding-3-small", ...language("gpt-4o-mini") },
  anthropic: language("claude-haiku-5-5"),
  openrouter: language("openai/gpt-4o"),
  jev: { decide: "jev-1.16.0" }
};
export const providerNames: Record<Hosted, string> = {
  gemini: "Google Gemini", openai: "OpenAI", anthropic: "Anthropic",
  openrouter: "OpenRouter", jev: "TypeSafe Jev"
};
const slot = z.enum(operations);
const provider = z.enum(providers);
const selection = z.strictObject({
  provider, model: z.string().max(120).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*(\/[a-zA-Z0-9][a-zA-Z0-9._-]*)?$/),
  credential: slot.nullable()
});
export type Selection = z.infer<typeof selection>;
export function compatible(op: Operation, { provider, model }: Selection) {
  if (model.length > 120 || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*(\/[a-zA-Z0-9][a-zA-Z0-9._-]*)?$/.test(model)) return false;
  if (!catalog[provider][op] || model.includes("..")) return false;
  if (provider === "openrouter") return model.includes("/") && model !== "openrouter/auto";
  if (model.includes("/")) return false;
  if (provider === "jev") return /^jev-(latest|\d+\.\d+\.\d+)$/.test(model);
  const embedding = /^(gemini-embedding-|text-embedding-)/.test(model);
  if (op !== "embed") return !embedding;
  return provider === "gemini" ? model.startsWith("gemini-embedding-") : model.startsWith("text-embedding-3-");
}
export const configuration = z.strictObject({
  mode: z.enum(["disabled", "byok", "managed"]),
  consent: z.boolean(),
  requests: z.number().int().min(0).max(10000),
  tokens: z.number().int().min(0).max(100000000),
  capabilities: z.partialRecord(slot, selection)
});
export const changeAI = configuration.extend({
  revision: z.number().int().nonnegative(),
  keys: z.partialRecord(slot, z.strictObject({
    provider, secret: z.string().min(1).max(2048).regex(/^[!-~]+$/)
  }).nullable())
});
export type Configuration = z.infer<typeof configuration>;
export type ChangeAI = z.infer<typeof changeAI>;
export type AISettings = Configuration & {
  revision: number;
  available: boolean;
  storage: boolean;
  managed: Configuration["capabilities"];
  credentials: Partial<Record<Operation, Hosted>>;
  usage: { requests: number; measured: number; estimated: number };
  ceilings: { requests: number; tokens: number };
  status: "disabled" | "unavailable" | "unverified";
};
