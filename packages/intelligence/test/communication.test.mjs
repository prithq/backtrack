import assert from "node:assert/strict";
import test from "node:test";
import { gateSamples, sampleEvidence, snapshot, supportedIntents } from "../dist/index.js";
function project(repositoryId) {
  const scope = { organizationId: "org", repositoryId };
  return {
    ...scope,
    requireEnvironment: false,
    items: gateSamples(scope, false).map((j) =>
      sampleEvidence(
        scope,
        j.item,
        j.assessment,
        j.data.dedupeKey,
        null,
        null,
        j.item.kind === "pull" ? { state: "ready", created: "2026-01-05" } : undefined
      )
    )
  };
}
test("workspace evidence has stable scope, priority and revision identity", () => {
  const a = project("a"),
    b = project("b");
  const read = (...ps) => snapshot("org", ps, { kind: "workspace" });
  const first = read(a, b);
  assert.equal(first.counts.contributions, 18);
  assert.equal(first.priorities[0].evidence.severity, "now");
  assert.equal(first.identity, read(b, a).identity);
  assert.throws(() => read({ ...b, items: a.items }));
  b.items[0].revision++;
  assert.notEqual(first.identity, read(a, b).identity);
});
test("reply intents require applicable findings", () => {
  const { items } = project("a");
  assert.ok(supportedIntents(items[0]).includes("reproduction"));
  assert.ok(supportedIntents(items[4]).includes("testing"));
  assert.deepEqual(supportedIntents(items[6]), ["acknowledge"]);
});
import { infer, replayWriting, writingJob } from "../dist/index.js";
test("generation binds scope, replies and replay to approved evidence", async () => {
  const a = project("a");
  const plan = snapshot("org", [a], { kind: "reply", number: 1, intent: "reproduction" });
  const job = writingJob(a, plan);
  const result = await infer(
    job.provider,
    {
      text: job.text,
      source: job.data.source + "@1",
      operation: "generate",
      maxOutput: 512,
      validateWriting: (v) => replayWriting(plan, v)
    },
    1000,
    4096
  );
  assert.match(result.writing.items[0].text, /reproduce/);
  assert.throws(() => replayWriting(plan, { ...result.writing, count: 42 }));
  assert.throws(() => replayWriting(snapshot("org", [project("b")], plan.target), result.writing));
});

import { evaluateWriting } from "./writing-evaluation.mjs";
test("writing-eval/v1 checks independent communication annotations and negative captures", async () => {
  const result = await evaluateWriting();
  for (const [metric, [actual, total]] of Object.entries(result.metrics))
    assert.equal(actual, total, metric);
});
