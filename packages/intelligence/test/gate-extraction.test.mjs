import test from "node:test";
import assert from "node:assert/strict";
import { gateJob, gateTask, decide, syntheticGate, applyGateDecision } from "../dist/index.js";

const facts = ["Observed: 500", "Expected: 200"];
const scope = { organizationId: "development", repositoryId: "extraction" };
const outcomes = {
  satisfied: "Ready for triage",
  partial: "Needs clarification",
  contradictory: "Needs maintainer judgment"
};

// Expected witnesses are specified by the fixture builder, independently of extraction.
async function check(lines, state, witnesses, separator = "\n") {
  const body = lines.join(separator);
  const source = { kind: "issue", number: 91, revision: 1, label: "bug", title: "Save fails", body };
  const { assessment, task } = gateJob(scope, source, false);
  const { usage, ...decision } = await decide(syntheticGate, task);
  assert.ok(usage.input > 0);
  const refs = (values) =>
    values.map((value) => {
      assert.ok(lines.includes(value));
      return "body:" + (lines.indexOf(value) + 1);
    });
  for (const result of [assessment, applyGateDecision(assessment, decision)]) {
    assert.equal(result.outcome, outcomes[state], body);
    assert.deepEqual(
      result.criteria,
      [
        { criterion: "observed", state: "satisfied", references: refs([facts[0]]) },
        {
          criterion: "expected",
          state: "satisfied",
          references: refs([
            lines.includes(facts[1]) ? facts[1] : lines[lines.indexOf("## Expected behavior") + 1]
          ])
        },
        { criterion: "steps", state, references: refs(witnesses) }
      ],
      body
    );
  }
  return assessment;
}

const unrelated = [
  "## Proposed solution",
  "1. Open Help",
  "2. Press F1",
  "3. Click Retry",
  "4. Click Close",
  "GET /help"
];
test("gate-extraction/v1 equivalent procedures preserve owners across combined transformations", async (t) => {
  let count = 0;
  for (const separator of ["\n", "\r\n", "\r"])
    for (const intro of ["First", "First,", "THEN,", "Next", "Finally,", "To reproduce,"])
      for (const marker of ["", "1. ", "- ", "* ", "2) "])
        for (const expanded of [false, true]) {
          const action = expanded
            ? "  " + marker + intro + "   CLICK   Save!"
            : "Steps: " + marker + intro + " click Save.";
          const lines = expanded
            ? [
                ...unrelated,
                facts[1],
                "## Steps to reproduce",
                "TODO",
                "",
                "Steps: TBD",
                action,
                facts[0]
              ]
            : [...facts, action];
          await check(lines, "satisfied", [action], separator);
          count++;
        }
  t.diagnostic(count + " generated reports per mode");
});

test("incomplete instructions and frequency claims remain partial", async () => {
  for (const value of [
    "First, click",
    "Then, TODO",
    "1. First, reproduced successfully",
    "- Never reproduces",
    "Next,",
    "Please click"
  ]) {
    const line = "Steps: " + value;
    await check([...facts, line], "partial", [line]);
  }
});

test("only comparable absolute claims conflict across versions and environments", async () => {
  const step = "Steps: Click Save";
  for (const [a, b, conflict] of [
    ["Ubuntu 22.04", "Ubuntu 22.10", false],
    ["Ubuntu 22.04", "Ubuntu 24.04", false],
    ["Ubuntu 22.04", "Ubuntu 22.04", true],
    ["Version 1.2.3", "Version 1.2.4", false],
    ["Version 1.2.3", "Version 1.2.3", true],
    ["Chrome 126.0.1", "Chrome 126.0.2", false],
    ["Node 20.11.0", "Node 20.11.0", true],
    ["Windows", "macOS", false],
    ["Linux", "Linux", true],
    ["unknown", "unknown", false],
    ["Windows", "", false],
    ["", "", true]
  ]) {
    const first = "Always reproduces" + (a ? " on " + a : "");
    const last = "Never reproduces" + (b ? " on " + b : "");
    for (const claims of [[first, last], [first + ". " + last + "."]])
      await check(
        [...facts, step, ...claims],
        conflict ? "contradictory" : "satisfied",
        conflict ? claims : [step]
      );
  }
  await check([...facts, step, "Sometimes reproduces", "Never reproduces on Linux"], "satisfied", [
    step
  ]);
});

test("foreign sections own actions and claims even after empty or placeholder steps", async () => {
  for (const heading of [
    "## Workaround",
    "Testing:",
    "## Expected behavior",
    "Proposed solution:",
    "## Other notes"
  ])
    for (const action of [
      "1. Click Retry",
      "Click Retry",
      "1. Run unit tests",
      "- Press Enter",
      "GET /help",
      "npm test"
    ]) {
      const placeholder = "Steps: TODO";
      const lines = [...facts, placeholder, heading, action, "Always reproduces", "Never reproduces"];
      // A second expected heading owns its first content line.
      if (heading === "## Expected behavior") {
        lines.splice(1, 1);
      }
      await check(lines, "partial", [placeholder]);
    }
  await check([...facts, "Steps:", ...unrelated], "partial", ["Steps:"]);
});

test("re-entering steps retains only relevant witnesses and rejects forged reconstruction", async () => {
  const step = "Steps: GET /index";
  const lines = [...facts, "Steps: TODO", ...unrelated, step];
  const base = await check(lines, "satisfied", [step]);
  base.criteria[2].references = ["body:5"];
  assert.throws(() => gateTask(base), /Unsupported/);
  const claims = ["Always reproduces on Node 22.1", "Never reproduces on Node 22.1"];
  await check([...lines, ...claims], "contradictory", claims);
  const valid = ["Open Settings", "Then, press Enter"];
  await check([...facts, "Repro:", ...valid], "satisfied", valid);
});
