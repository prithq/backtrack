import test from "node:test";
import assert from "node:assert/strict";
import { gateSamples, sampleEvidence, snapshot, writingJob, replayWriting } from "../dist/index.js";

const scope = { organizationId: "grounding", repositoryId: "example" };
const samples = gateSamples(scope, false);
function item(number, relation = null) {
  const job = samples.find((j) => j.item.number === number);
  return sampleEvidence(scope, job.item, job.assessment, job.data.dedupeKey, null, relation);
}

test("writing-grounding/v1 distinguishes statements, contributions and confirmation", async () => {
  let requests = 0, tokens = 0, rejected = 0;
  async function check(items, target, section, expected, forbidden) {
    const plan = snapshot(scope.organizationId, [{ ...scope, requireEnvironment: false, items }], target);
    const job = writingJob(scope, plan);
    const { value, usage } = await job.provider.invoke({
      operation: "generate", source: job.data.source + "@1", text: job.text
    }, new AbortController().signal);
    requests++;
    tokens += usage.input + usage.output;
    const output = replayWriting(plan, value);
    const result = output.items.find((i) => i.section === section);
    assert.match(result.text, expected);
    assert.doesNotMatch(result.text, /reports|two contributions|both issues|three issues/i);
    for (const text of forbidden) {
      const changed = structuredClone(value);
      changed.items.find((i) => i.section === section).text = text;
      assert.throws(() => replayWriting(plan, changed));
      rejected++;
    }
  }

  // One issue, two opposing statements. Neither implies a second reporter or issue.
  const single = [item(9)];
  const unsupported = ["Please reconcile the two reports.", "Both issues contradict each other."];
  for (const target of [{ kind: "reply", number: 9, intent: "follow-up" }, { kind: "workspace" }]) {
    await check(single, target, "investigate", /conflicting reproduction statements/i, unsupported);
  }
  for (const [confirmed, outcome, expected] of [
    [false, "duplicate", /possible duplicate of #2/],
    [true, "duplicate", /confirmed duplicate of #2/],
    [false, "related", /possible connection to #2/],
    [true, "related", /confirmed connection to #2/]
  ]) {
    const other = item(2);
    const pair = [item(1, { other: 2, revision: other.revision, kind: "issue", key: "pair", confirmed, outcome }), other];
    const invalid = ["There are three issues.", "The maintainer confirmed duplicates #2 and #3."];
    await check(pair, { kind: "repository" }, "related", expected, invalid);
    await check(pair, { kind: "reply", number: 1, intent: "related" }, "related",
      /possibly related contribution #2/, invalid);
  }
  console.log({ requests, tokens, rejected });
});
