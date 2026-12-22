import { cases, coverageCases } from "./gate-regressions.mjs";
import {
  gateJob,
  gateSamples,
  development,
  gateRelationships,
  decide,
  syntheticGate,
  applyGateDecision
} from "../dist/index.js";

const scope = { organizationId: "offline", repositoryId: "corrections" };
export function supportCheck(finding, fixture) {
  const lines = fixture.body.split(/\r\n?|\n/);
  const allowed = fixture.support[finding.criterion] ?? [];
  const cited = finding.references.map((ref) => Number(ref.slice(5)));
  return {
    supported: !!cited.length && cited.every((n) => allowed.includes(n)),
    placeholders:
      !!cited.length && cited.every((n) => /^(?:.*?:\s*)?(?:todo|tbd)\s*$/i.test(lines[n - 1] ?? ""))
  };
}

export async function regressions(assisted) {
  const metrics = {},
    failures = [],
    groups = new Map();
  let requests = 0,
    tokens = 0;
  function record(key, pass, name, expected = true) {
    const count = (metrics[key] ??= [0, 0]);
    count[1]++;
    if (pass) count[0]++;
    if (pass !== expected) failures.push({ key, name });
  }
  for (const [i, example] of cases.entries()) {
    const { title, body, outcome, support, group } = example;
    const job = gateJob(
      scope,
      { kind: "issue", number: 1000 + i, revision: 1, title, body, label: "bug" },
      false
    );
    let result = job.assessment;
    if (assisted) {
      const { usage, ...d } = await decide(syntheticGate, job.task);
      tokens += usage.input + usage.output;
      requests++;
      result = applyGateDecision(result, d);
    }
    record("outcome", result.outcome === outcome, title);
    if (group) {
      const signature = JSON.stringify([result.outcome, result.criteria]);
      if (groups.has(group)) record(group + "Invariance", groups.get(group) === signature, title);
      else groups.set(group, signature);
    }
    const lines = body.split(/\r\n?|\n/);
    for (const f of result.criteria) {
      for (const ref of f.references)
        record(
          "structural",
          /^body:[1-9]\d*$/.test(ref) && !!lines[Number(ref.slice(5)) - 1]?.trim(),
          title
        );
      record("satisfaction", (f.state === "satisfied") === Object.hasOwn(support, f.criterion), title);
      if (f.state !== "satisfied") continue;
      const { supported, placeholders } = supportCheck(f, example);
      record("supported", supported, title);
      record("unsupportedSatisfied", !supported, title, false);
      record("placeholderOnly", placeholders, title, false);
    }
  }
  for (const [id, ids, expected] of coverageCases) {
    const source = gateSamples(scope, false).find((j) => j.item.number === id).item;
    const coverage = development.map((item) => ({
      item,
      current: ids.includes(item.number),
      outdated: false
    }));
    const actual = gateRelationships(source, coverage, []);
    record("coverage", actual.relationshipCoverage === expected, id);
  }
  return { version: "gate-regressions/v1", assisted, metrics, requests, tokens, failures };
}
if (import.meta.main)
  for (const mode of [false, true]) {
    const report = await regressions(mode);
    console.log(JSON.stringify(report));
    if (report.failures.length) process.exitCode = 1;
  }
