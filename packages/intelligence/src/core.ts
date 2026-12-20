import { createHash } from "node:crypto";
import { decisionResult, decisionTask, type DecisionTask } from "./decision.js";
import type { Hosted, Operation } from "@backtrack/shared";
export type { Operation } from "@backtrack/shared";
import { z } from "zod";

export const dimensions = 768;
export const analyzerVersion = "synthetic/v1";
export const promptVersion = "interpret/v1";
export const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex");

const sentence = z.string().trim().min(1).max(400);
export const interpretation = z.strictObject({
  type: sentence,
  summary: sentence,
  sources: z.array(sentence).min(1).max(10),
  evidence: z.array(sentence).min(1).max(10),
  conclusion: sentence,
  nextStep: sentence,
  limitations: sentence
});
export const syntheticInterpretation = interpretation.extend({
  type: z.literal("synthetic.observation"),
  sources: z.array(sentence).length(1),
  evidence: z.array(sentence).length(1)
});

export const finding = interpretation.extend({
  certainty: z.literal("inferred"),
  provider: sentence,
  model: sentence,
  analyzerVersion: sentence,
  promptVersion: sentence
});


export type Usage = { input?: number; output?: number };
// Two fields at this bound fit a PostgreSQL Int charge. Daily sums across
// 10,000 attempts also remain exact JS integers. Never coerce wire values.
const tokenCount = z.number().int().min(0).max(100_000_000);
function normalizeUsage(raw?: Usage): Usage {
  const measured: Usage = {};
  for (const key of ["input", "output"] as const) {
    const count = tokenCount.safeParse(raw?.[key]);
    if (count.success) measured[key] = count.data;
  }
  return measured;
}

export function settleUsage(reservation: number, raw?: Usage) {
  const { input, output } = normalizeUsage(raw);
  const measured = (input ?? 0) + (output ?? 0);
  return {
    inputTokens: input ?? null, outputTokens: output ?? null,
    chargedTokens: input != null && output != null ? measured : Math.max(reservation, measured)
  };
}

export type Request = {
  operation: Operation;
  task?: DecisionTask;
  text: string;
  source: string;
  maxOutput: number;
};
export type Result = { value: unknown; usage: Usage };
export interface Provider {
  name: "fake" | Hosted;
  models: Partial<Record<Operation, string>>;
  invoke(request: Request, signal: AbortSignal): Promise<Result>;
}

export class Failure extends Error {
  readonly usage: Usage;
  constructor(readonly category: "timeout" | "cancelled" | "invalid" | "transient" | "provider" | "input",
    usage: Usage = {}, message: string = category) {
    super(message);
    this.usage = normalizeUsage(usage);
  }
}

export const prompt = ({ source, text }: Request) => JSON.stringify({
  source, evidence: source + "#text", text
});

export async function infer(provider: Provider, request: Request, timeoutMs: number,
  maxBytes: number, cancel?: AbortSignal) {
  const { operation, source } = request;
  const model = provider.models[operation];
  const task = operation === "decide" ? decisionTask.safeParse(request.task) : null;
  if (!model || (task && !task.success)) throw new Failure("input");
  if (task?.success) request = { ...request, task: task.data };
  const input = operation === "decide" ? JSON.stringify(request.task)
    : operation === "embed" ? request.text : prompt(request);
  if (Buffer.byteLength(input) > maxBytes)
    throw new Failure("input");
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = cancel ? AbortSignal.any([deadline, cancel]) : deadline;
  try {
    signal.throwIfAborted();
    const result = await provider.invoke(request, signal);
    signal.throwIfAborted();
    const { value } = result;
    const usage = normalizeUsage(result.usage);
    if (operation === "decide" && request.task) {
      try {
        return { usage, decision: decisionResult(request.task, value, provider.name, model) };
      } catch {
        throw new Failure("invalid", usage);
      }
    }
    if (operation === "embed") {
      const vector = z.array(z.number()).length(dimensions).safeParse(value);
      if (!vector.success) throw new Failure("invalid", usage);
      return { usage, embedding: vector.data };
    }
    const body = syntheticInterpretation.safeParse(value);
    if (!body.success) throw new Failure("invalid", usage);
    const parsed = finding.safeParse({
      ...body.data,
      provider: provider.name, model: provider.models.generate,
      analyzerVersion, promptVersion, certainty: "inferred"
    });
    if (!parsed.success || parsed.data.sources[0] !== source ||
        parsed.data.evidence[0] !== source + "#text") throw new Failure("invalid", usage);
    return { usage, finding: parsed.data };
  } catch (error) {
    if (signal.aborted) throw new Failure(cancel?.aborted ? "cancelled" : "timeout");
    if (error instanceof Failure) throw error;
    throw new Failure(error instanceof z.ZodError ? "invalid" : "provider");
  }
}


export async function decide(provider: Provider, task: DecisionTask, signal?: AbortSignal) {
  const result = await infer(provider, {
    operation: "decide", task, text: task.context, source: task.sources[0]?.reference,
    maxOutput: 512
  }, 15000, 32000, signal);
  if (!result.decision) throw new Failure("invalid");
  return { ...result.decision, usage: result.usage };
}
