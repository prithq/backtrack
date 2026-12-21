import test from "node:test";
import assert from "node:assert/strict";
import { gateJob, applyGateDecision, syntheticGate, decide } from "../dist/index.js";

const scope = { organizationId: "review", repositoryId: "sample" };
const facts = "Observed: 500\nExpected: 200\n";
const ready = "Ready for triage";
const clarify = "Needs clarification";
const judge = "Needs maintainer judgment";
const source = { kind: "issue", number: 42, label: "bug", revision: 1, title: "Export fails" };
async function both(body, expected, extra = {}) {
  const job = gateJob(scope, { ...source, body, ...extra }, false);
  const { usage, ...decision } = await decide(syntheticGate, job.task);
  assert.ok(usage.input);
  assert.equal(job.assessment.outcome, expected, body);
  assert.equal(applyGateDecision(job.assessment, decision).outcome, expected, body);
  return job;
}
test("F1 equivalent titles and procedure wording preserve both outcomes", async () => {
  for (const title of [
    "Export doesn't work on Windows",
    "Export does not work on Windows",
    "EXPORT FAILS!",
    "hey, export's busted",
    "The export operation fails on a Windows workstation when attempting a download."
  ])
    for (const step of [
      "Click Export",
      "click EXPORT!",
      "Please click Export to download the entire file."
    ])
      await both(facts + "Steps: " + step, ready, { title });
  await both(facts, clarify);
  await both(facts + "Always reproduces\nNever reproduces", judge);
});

test("F4 normalized logical lines preserve raw identity and revision fences", async () => {
  const lines = [
    "## Observed",
    "",
    "500",
    "Expected:",
    "200",
    "",
    "## Steps",
    "",
    "Click Export",
    "then Save"
  ];
  const keys = new Set();
  for (const sep of ["\n", "\r\n", "\r", "mixed"]) {
    const body = lines
      .map((line, i) => line + (sep === "mixed" ? ["\n", "\r\n", "\r"][i % 3] : sep))
      .join("");
    const job = await both(body, ready);
    assert.deepEqual(
      job.assessment.criteria.map((c) => c.references),
      [["body:3"], ["body:5"], ["body:9"]]
    );
    keys.add(job.data.dedupeKey);
    assert.notEqual(
      job.data.dedupeKey,
      gateJob(scope, { ...source, body, revision: 2 }, false).data.dedupeKey
    );
    await both((facts + "Steps: GET /index").replaceAll("\n", sep === "mixed" ? "\r" : sep), ready);
  }
  assert.equal(keys.size, 4);
});

test("F2 frequency and unsupported successes are not reproduction procedures", async () => {
  for (const text of [
    "Never reproduces",
    "Always reproduces",
    "Sometimes reproduces",
    "I reproduced it successfully",
    "Steps: reproduced",
    "Steps: 100% reproducible",
    "Steps: reproduction succeeded",
    "Steps: couldn't reproduce",
    "Steps: Always reproduces on Windows\nNever reproduces on Mac"
  ]) {
    const j = await both(facts + text, clarify);
    assert.ok(j.assessment.missing.includes("steps"));
  }
  await both(facts, clarify);
  await both(null, "Insufficient evidence");
});
test("F2 concise procedures, intermittence and scoped conflicts", async () => {
  for (const step of [
    "GET /index",
    "click Save",
    "Reload",
    "npm test",
    "1. Press Enter",
    "open Settings"
  ])
    await both(facts + "Steps: " + step + "\nSometimes reproduces", ready);
  await both(facts + "Steps: click Save\nAlways reproduces on Windows\nNever reproduces on Mac", ready);
  await both(
    facts + "Steps: click Save\nAlways reproduces on Windows\nNever reproduces on Windows",
    judge
  );
});
import { gateTask, replayGate, prepareGate } from "../dist/index.js";
test("F3 select support before truncating, independent of placeholder order", async () => {
  for (const count of [4, 30]) {
    const blanks = "Steps: TODO\n".repeat(count);
    for (const [steps, n] of [
      [blanks + "Steps: GET /index", count + 3],
      ["Steps: GET /index\n" + blanks, 3]
    ]) {
      const j = await both(facts + steps, ready);
      assert.deepEqual(j.assessment.criteria[2].references, ["body:" + n]);
      assert.match(j.task.questions.at(-1).criteria, new RegExp("body:" + n + "\\?"));
    }
  }
  const j = await both("Observed: TODO.\nExpected: TBD\n" + facts + "Steps: Reload\n".repeat(11), ready);
  assert.deepEqual(
    j.assessment.criteria.map((c) => c.references),
    [["body:3"], ["body:4"], ["body:5", "body:6", "body:7", "body:8"]]
  );
  const conflict = await both(
    facts + "Steps: Reload\n".repeat(8) + "Always reproduces\nNever reproduces",
    judge
  );
  assert.deepEqual(conflict.assessment.criteria[2].references, ["body:11", "body:12"]);
});
test("F3 invented support fails even at valid line numbers and in replay", async () => {
  const job = await both(facts + "Steps: TODO\nSteps: GET /index", ready);
  const { usage, ...decision } = await decide(syntheticGate, job.task);
  assert.ok(usage.input);
  for (const references of [[], ["body:1"], ["body:3"], ["body:99"]]) {
    const forged = structuredClone(job.assessment);
    forged.criteria[2].references = references;
    assert.throws(() => gateTask(forged), /Unsupported/);
    assert.throws(() => applyGateDecision(forged, decision), /Unsupported/);
    assert.throws(
      () =>
        replayGate(
          forged,
          job.task,
          { answers: decision.answers.map(() => ({ answer: "clear" })) },
          "fake",
          "offline"
        ),
      /Unsupported/
    );
  }
  const unsupported = await both(facts + "Steps: TODO", clarify);
  assert.throws(() => applyGateDecision(unsupported.assessment, decision));
  const oversized = { ...source, body: "x".repeat(8001) };
  const limited = prepareGate(oversized, job.assessment.profile);
  assert.ok(limited.abstained);
  assert.throws(() => gateTask(limited));
  assert.throws(() =>
    gateTask(prepareGate({ ...source, body: "\x01".repeat(8000) }, job.assessment.profile))
  );
});
