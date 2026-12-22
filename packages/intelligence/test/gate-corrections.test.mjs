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
      [["body:3"], ["body:5"], ["body:9", "body:10"]]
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

import { regressions, supportCheck } from "./gate-regression-evaluation.mjs";
import { cases } from "./gate-regressions.mjs";
test("Independent line annotations flag placeholder-only and unrelated evidence", () => {
  const sample = cases.find((c) => c.title === "Late procedure");
  const check = (n) => supportCheck({ criterion: "steps", references: ["body:" + n] }, sample);
  assert.deepEqual(check(3), { supported: false, placeholders: true });
  assert.deepEqual(check(1), { supported: false, placeholders: false });
  assert.deepEqual(check(7), { supported: true, placeholders: false });
});
test("F1–F5 annotated corrective corpus passes in both modes", async () => {
  for (const mode of [false, true]) assert.deepEqual((await regressions(mode)).failures, []);
});

import { development, gateRelationships } from "../dist/index.js";
test("F5 negative evidence requires exact content, revision and both compatible endpoints", () => {
  const [left, right] = development;
  const coverage = [left, right].map((item) => ({ item, current: true, outdated: false }));
  const pair = { left, right, outcome: "distinct" };
  const read = (source, p = pair) => gateRelationships(source, coverage, [p]);
  assert.equal(read(left).relationships[0].outcome, "distinct");
  assert.equal(read({ ...left, revision: 2 }).relationshipCoverage, "stale");
  assert.equal(read({ ...left, body: "changed" }).relationshipCoverage, "stale");
  assert.deepEqual(read(left, { ...pair, right: { ...right, revision: 9 } }).relationships, []);
  assert.deepEqual(read(left, { ...pair, left: { ...left, body: "changed" } }).relationships, []);
  coverage[1].current = false;
  assert.deepEqual(read(left).relationships, []);
});

test("A single instruction or a later procedure line suffices without borrowing from other fields", async () => {
  for (const steps of [
    "1. Click Save",
    "GET /index",
    "Steps: I click Save",
    "Steps: please press Enter"
  ])
    await both(facts + steps, ready);
  const job = await both(facts + "## Steps\nTODO\n\nClick Save", ready);
  assert.deepEqual(job.assessment.criteria[2].references, ["body:6"]);
  await both(facts + "Steps: never reproduces\nEnvironment: Windows\nClick Save", clarify);
});
