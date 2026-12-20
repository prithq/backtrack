export const fixtures = {
  1: "Synthetic report: opening the sample document leaves the preview blank.",
  2: "Synthetic report: the preview works after reopening the sample document."
} as const;

/** Expected labels for offline contract evaluation, never training examples. */
export const decisionCorpus = [
  ["duplicate", "Preview blank on first open. Opening the same file initially shows nothing.", "duplicate"],
  ["related", "Preview blank on first open. Preview slow after reopening.", "related"],
  ["distinct", "Preview toolbar icon missing. Preview export corrupts PNG.", "distinct"],
  ["reproduction", "It broke. No steps or version supplied.", "no"],
  ["intent", "Perhaps previews could be different.", null],
  ["readiness", "Steps and expected output included, environment missing.", "partial"],
  ["insufficient", "No description.", null],
  ["contradiction", "Always fails. Same environment and steps never fail.", null]
] as const;
