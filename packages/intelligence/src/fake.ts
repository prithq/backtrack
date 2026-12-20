import { dimensions, fingerprint, type Provider } from "./core.js";

export const fake: Provider = {
  name: "fake",
  models: { decide: "fake-decision-v1", generate: "fake-summary-v1", embed: "fake-vector-v1" },
  async invoke({ operation, source, text, task }, signal) {
    signal.throwIfAborted();
    if (operation === "decide") return { value: { answers: task?.questions.map(() => ({ answer: null })) }, usage: {} };
    const bytes = Buffer.from(fingerprint(text), "hex");
    return {
      usage: {},
      value: operation === "embed"
        ? Array.from({ length: dimensions }, (_, i) => bytes[i % bytes.length] / 255)
        : {
            type: "synthetic.observation", summary: "Preview behavior reported.",
            sources: [source], evidence: [source + "#text"],
            conclusion: "Preview state may depend on reopening.",
            nextStep: "Compare the first and second open.",
            limitations: "Synthetic fixture only. No reproduction performed."
          }
    };
  }
};
