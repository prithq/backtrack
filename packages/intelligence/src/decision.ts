import { z } from "zod";

const text = z.string().trim().min(1).max(400);
const options = z.array(text).min(2).max(12).refine(a => new Set(a).size === a.length);
const question = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("binary"), criteria: text }),
  z.strictObject({ kind: z.literal("choice"), criteria: text, options }),
  z.strictObject({ kind: z.literal("rubric"), criteria: text, options })
]);
export const decisionTask = z.strictObject({
  task: text, version: text, evaluationVersion: text.optional(),
  context: z.string().min(1).max(32000),
  sources: z.array(z.strictObject({ reference: text, revision: text })).min(1).max(8),
  questions: z.array(question).min(1).max(8)
});
export type DecisionTask = z.infer<typeof decisionTask>;
export const structuredAnswers = z.strictObject({
  answers: z.array(z.strictObject({ answer: z.string().nullable() }))
});
const probability = z.number().min(0).max(1);
const distribution = z.record(z.string(), probability);
const jevAnswer = z.discriminatedUnion("type", [
  z.object({ type: z.literal("noul"), noul: probability }),
  z.object({ type: z.literal("choice"), choice: z.string(), probabilities: distribution,
    confidence: probability.nullable() }),
  z.object({ type: z.literal("score"), score: z.number(), probabilities: distribution,
    confidence: probability.nullable(), legend: z.record(z.string(), z.string()) })
]);
const tokens = z.number().int().min(0).max(100000000);
export const jevUsage = z.object({ input_tokens: tokens, output_tokens: tokens });
const response = z.object({ model: text, answers: z.record(z.string(), jevAnswer), usage: jevUsage });
const check = (condition: boolean) => { if (!condition) throw Error("Invalid assessment"); };

export function decisionResult(task: DecisionTask, raw: unknown, provider: string, model: string) {
  const dedicated = provider === "jev" ? response.parse(raw) : null;
  const structured = dedicated ? null : structuredAnswers.parse(raw);
  const count = task.questions.length;
  check((dedicated ? Object.keys(dedicated.answers).length : structured?.answers.length) === count);
  const answers = task.questions.map((q, i) => {
    const labels = q.kind === "binary" ? ["yes", "no"] : q.options;
    const base = { kind: q.kind, criteria: q.criteria, options: labels };
    if (structured) {
      const answer = structured.answers[i].answer;
      check(answer === null || labels.includes(answer));
      return { ...base, status: answer === null ? "abstained" : "answered", answer, probabilities: null };
    }
    const a = dedicated?.answers["q" + i];
    if (!a) throw Error("Missing question");
    if (a.type === "noul") {
      check(q.kind === "binary");
      return { ...base, status: "assessed", probabilityYes: a.noul };
    }
    const ids = labels.map((_, j) => a.type === "choice" ? "o" + j : String(j));
    if (a.type === "choice") ids.push("abstain");
    const values = ids.map(id => a.probabilities[id]);
    check(Object.keys(a.probabilities).length === ids.length &&
      Math.abs(values.reduce((sum, n) => sum + n, 0) - 1) < 0.001);
    const metadata = { ...base, probabilities: a.probabilities, providerConfidence: a.confidence };
    if (a.type === "choice") {
      check(q.kind === "choice" && ids.includes(a.choice));
      // Allow floating-point noise in ties, never a confidence cutoff.
      check(Math.max(...values) - a.probabilities[a.choice] <= 1e-9);
      const abstained = a.choice === "abstain";
      return { ...metadata, status: abstained ? "abstained" : "answered",
        answer: abstained ? null : labels[ids.indexOf(a.choice)] };
    }
    check(q.kind === "rubric" && Object.keys(a.legend).length === labels.length &&
      labels.every((label, j) => a.legend[j] === label) && a.score >= 0 && a.score <= labels.length - 1 &&
      Math.abs(values.reduce((sum, p, j) => sum + p * j, 0) - a.score) < 0.01);
    return { ...metadata, status: "assessed", expectedScore: a.score };
  });
  return {
    task: task.task, version: task.version, evaluationVersion: task.evaluationVersion ?? null,
    sources: task.sources, provider, model, resolvedModel: dedicated?.model ?? model,
    answers, limitations: dedicated
      ? "Provider estimates only. Binary and rubric assessments have no abstention label."
      : "Structured interpretation without probability estimates."
  };
}

export function previewTask(context: string, revision: string): DecisionTask {
  return {
    task: "Synthetic preview", version: "preview/v1", evaluationVersion: "fixtures/v1",
    context, sources: [{ reference: "synthetic-preview", revision }],
    questions: [{ kind: "binary", criteria: "Does the report mention reopening?" }]
  };
}
