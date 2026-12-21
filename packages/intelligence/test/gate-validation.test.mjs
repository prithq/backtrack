import assert from "node:assert/strict";
import test from "node:test";
import { gateJob, gateTask, applyGateDecision, decide, syntheticGate } from "../dist/index.js";

async function check(lines, support, sep = "\n") {
  const body = ["Observed: 500", "Expected: 200", ...lines].join(sep);
  const { assessment, task } = gateJob(
    { organizationId: "fixture", repositoryId: "validation" },
    { number: 12, kind: "issue", revision: 1, title: "Save fails", label: "bug", body },
    false
  );
  const { usage, ...decision } = await decide(syntheticGate, task);
  assert.ok(usage.input);
  for (const result of [assessment, applyGateDecision(assessment, decision)]) {
    assert.equal(result.outcome, support.length ? "Ready for triage" : "Needs clarification", body);
    assert.deepEqual(
      result.criteria[2],
      {
        criterion: "steps",
        state: support.length ? "satisfied" : "partial",
        references: (support.length ? support : [3]).map((n) => "body:" + n)
      },
      body
    );
  }
  return assessment;
}
test("gate-validation/v1 requires a substantive argument across wrappers and instruction formats", async (t) => {
  let count = 0;
  for (const sep of ["\n", "\r\n", "\r"])
    for (const prefix of ["", "- First, ", "2. Then, "])
      for (const action of ["run", "click", "type", "press", "npm"])
        for (const operand of [
          "",
          "TODO",
          "[TODO]",
          "<TBD>",
          "(N/A)",
          "**unknown**",
          "...",
          "!",
          " . ",
          "' '"
        ]) {
          await check(["Steps: " + prefix + action + " " + operand], [], sep);
          count++;
        }
  t.diagnostic(count + " negative reports per mode");
});

test("literal punctuation, targets, paths, requests and standalone actions retain their evidence", async () => {
  for (const instruction of [
    'type "."',
    "press ':'",
    'click "Save as…"',
    "enter `?`",
    "run ./bin/test --version=1.2.3",
    "GET /",
    "POST /v1.2/items?id=2",
    "GET https://demo.test:9090/x",
    "visit https://demo.test:8080/a:b",
    "open C:\\work\\log.txt",
    "npm run test:unit",
    "set mode: verbose",
    "type Error: connection refused",
    "curl -H 'X-ID: 42' https://demo.test",
    "connect localhost:3000",
    "Reload",
    "Save",
    "Log in"
  ])
    await check(["## Steps", "First, " + instruction, "Then, press Enter"], [4, 5]);
});

const sections = [
  "Testing:",
  "Testing & verification:",
  "**Testing:**",
  "**Testing**:",
  "_Other notes:_",
  "__Post-deploy checks__:",
  "### More (optional)",
  "Test-plan (CI):",
  "- **Other & related:**",
  "## Testing & verification"
];
test("unknown fields interrupt reproduction and cannot displace later witnesses", async (t) => {
  let count = 0;
  for (const field of sections)
    for (const steps of ["Steps:", "Steps: TODO"])
      for (const marker of ["1. ", "- "]) {
        const foreign = [
          steps,
          field,
          marker + "Run unit tests",
          "2. Run lint",
          "3. Open reports",
          "4. Click Close"
        ];
        await check(foreign, []);
        const corrected = await check([...foreign, "**Steps:** GET /index"], [9], "\r\n");
        corrected.criteria[2].references = ["body:5"];
        assert.throws(() => gateTask(corrected), /Unsupported/);
        count += 2;
      }
  t.diagnostic(count + " ownership reports per mode");
});
test("argument eligibility and section ownership precede the four-reference cap", async () => {
  for (const field of sections)
    await check(
      [
        "Steps: First, click [TODO]",
        field,
        "1. Run unit tests",
        "## Reproduction",
        "- Run <TBD>",
        "1. Click Save",
        "2. Reload",
        "3. Press Enter",
        "4. Save",
        "5. Refresh"
      ],
      [8, 9, 10, 11],
      "\r"
    );
});

test("multiple missing markers cannot stand in for an argument and HTTP queries retain colons", async () => {
  await check(["Repro: Run [TODO] / [TBD]"], []);
  await check(["## Repro", "GET /?foo=:"], [4]);
});

test("populated fields with action-like labels still interrupt reproduction", async () => {
  for (const field of [
    "Build & test: pending",
    "Run checks (optional): skipped",
    "Build & test:pending"
  ])
    await check(["Steps: TODO", field, "1. Run unit tests"], []);
});
