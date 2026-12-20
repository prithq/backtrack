import type { DecisionTask } from "./decision.js";

export const fixtures = {
  1: "Synthetic report: opening the sample document leaves the preview blank.",
  2: "Synthetic report: the preview works after reopening the sample document."
} as const;

type Question = DecisionTask["questions"][number];
const relationship: Question = {
  kind: "choice",
  criteria: "How do the two reports relate? Duplicate means the same underlying problem.",
  options: ["duplicate", "related", "distinct"]
};
const reproduction: Question = {
  kind: "binary",
  criteria: "Are there concrete steps to reproduce the reported behavior?"
};
const intent: Question = {
  kind: "choice",
  criteria: "What change does the author explicitly request?",
  options: ["bug fix", "feature"]
};
const readiness: Question = {
  kind: "rubric",
  criteria: "Assess whether steps, expected behavior and environment are supplied.",
  options: ["missing all", "partial", "all supplied"]
};

// Hold expectations outside provider input. Null denotes insufficient evidence.
function example(id: string, context: string, question: Question, expected: string | null) {
  const task: DecisionTask = {
    task: "Synthetic maintenance assessment", version: "rubrics/v1", evaluationVersion: "corpus/v1",
    sources: [{ reference: "synthetic/" + id, revision: "1" }], context, questions: [question]
  };
  return { id, task, expected };
}

export const decisionCorpus = [
  example("duplicate", "A: Blank preview on first open. B: Opening the same file initially shows nothing.", relationship, "duplicate"),
  example("related", "A: Blank preview on first open. B: Preview slow after reopening.", relationship, "related"),
  example("distinct", "A: Preview toolbar icon missing. B: Preview export corrupts PNG.", relationship, "distinct"),
  example("reproduction", "It broke. No steps or version supplied.", reproduction, "no"),
  example("intent", "Perhaps previews could be different.", intent, null),
  example("readiness", "Steps and expected output included, environment missing.", readiness, "partial"),
  example("insufficient", "No description.", intent, null),
  example("contradiction", "A: Always fails. B: Same environment and steps never fail. No further details.", relationship, null)
];
