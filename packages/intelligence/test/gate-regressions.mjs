// Independently annotated logical lines. Not imported by the adapters or readiness-eval/v1.
const bug = "Observed: 500\nExpected: 200\n";
const ready = "Ready for triage",
  clarify = "Needs clarification",
  judge = "Needs maintainer judgment";
const good = { observed: [1], expected: [2], steps: [3] },
  incomplete = { observed: [1], expected: [2] };
const make = (title, body, support = good, outcome = ready, group) => ({
  title,
  body,
  support,
  outcome,
  group
});
export const cases = [
  ...[
    "Export does not work on Windows",
    "Export doesn't work on Windows",
    "EXPORT DOESN'T WORK!",
    "hey, export broke",
    "The export operation fails on my Windows workstation."
  ].map((title) => make(title, bug + "Steps: GET /index", good, ready, "style")),
  ...[
    "Never reproduces",
    "Always reproduces",
    "Sometimes reproduces",
    "Steps: Reproduced successfully",
    "Steps: TODO"
  ].map((claim) => make("Claim", bug + claim, incomplete, clarify)),
  make("Intermittent", bug + "Steps: Click Save\nSometimes reproduces"),
  make("Conflict", bug + "Always reproduces\nNever reproduces", incomplete, judge),
  make("Late procedure", bug + "Steps: TODO\n".repeat(4) + "Steps: GET /index", { ...good, steps: [7] }),
  make("Reordered", "Steps: GET /index\nSteps: TODO\n" + bug, {
    steps: [1],
    observed: [3],
    expected: [4]
  }),
  make("Placeholder headings", "Observed: TODO\nExpected: TBD\n" + bug + "Steps: Press Enter", {
    observed: [3],
    expected: [4],
    steps: [5]
  }),
  ...["\n", "\r\n", "\r"].map((sep) =>
    make(
      "Line endings",
      ["Observed: 500", "Expected: 200", "Steps: GET /index"].join(sep),
      good,
      ready,
      "newline"
    )
  ),
  make("Mixed", "Observed: 500\rExpected: 200\r\nSteps: GET /index\n", good, ready, "newline")
];
// Gate sample, current semantic IDs, expected contribution-specific coverage.
export const coverageCases = [
  [8, [1, 2, 3, 4, 5, 6, 7], "unavailable"],
  [8, [1], "unavailable"],
  [2, [1], "unavailable"],
  [1, [1], "embedded"],
  [2, [1, 2], "embedded"],
  [9, [1, 2, 3], "unavailable"]
];
