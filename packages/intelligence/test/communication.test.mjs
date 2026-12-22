import assert from "node:assert/strict";
import test from "node:test";
import { gateSamples, sampleEvidence, snapshot, supportedIntents } from "../dist/index.js";
function project(repositoryId) {
  const scope = { organizationId: "org", repositoryId };
  return {
    ...scope,
    requireEnvironment: false,
    items: gateSamples(scope, false).map((j) =>
      sampleEvidence(scope, j.item, j.assessment, j.data.dedupeKey, null, null)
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
