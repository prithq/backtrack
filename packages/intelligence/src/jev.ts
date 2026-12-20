import { Failure, type Provider } from "./core.js";
import { jevUsage } from "./decision.js";

export function jev(key: string, model: string): Provider {
  return {
    name: "jev", models: { decide: model },
    async invoke(request, signal) {
      if (!request.task || request.operation !== "decide") throw new Failure("input");
      const task = request.task;
      if (task.questions.some(q => q.kind === "rubric" && q.options.length > 10))
        throw new Failure("input", {}, "Jev Score supports at most 10 rubric levels.");
      const questions = Object.fromEntries(task.questions.map((q, i) => {
        const instructions = q.criteria;
        const value = q.kind === "binary" ? { type: "noul", instructions }
          : q.kind === "rubric" ? { type: "score", instructions, criteria: q.options }
          : { type: "choice", instructions, criteria: {
              ...Object.fromEntries(q.options.map((label, j) => ["o" + j, label])),
              abstain: "Insufficient or contradictory evidence"
            }};
        return ["q" + i, value];
      }));
      const response = await fetch("https://api.typesafe.ai/v1/systemone", {
        method: "POST", signal, redirect: "error",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify({ model, state: task.context, questions })
      });
      if (!response.ok) throw new Failure(response.status === 429 || response.status >= 500 ? "transient" : "provider");
      const value = await response.json().catch(() => null);
      const usage = jevUsage.safeParse(value?.usage);
      if (!usage.success) throw new Failure("invalid");
      return { value, usage: { input: usage.data.input_tokens, output: usage.data.output_tokens } };
    }
  };
}
