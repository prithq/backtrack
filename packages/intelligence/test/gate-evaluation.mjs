import { performance } from "node:perf_hooks";
import { heldOut } from "./gate-held-out.mjs";
import { gateJob, decide, syntheticGate, applyGateDecision } from "../dist/index.js";

export async function evaluate(assisted) {
  const metrics = {},
    misses = [];
  let requests = 0,
    tokens = 0;
  const start = performance.now();
  for (const example of heldOut) {
    const { name, source, criteria, outcome, intent, requireEnvironment } = example;
    const check = (metric, match) => {
      const counts = (metrics[metric] ??= [0, 0]);
      counts[1]++;
      if (match) counts[0]++;
    };
    const job = gateJob(
      { organizationId: "offline", repositoryId: "books" },
      source,
      requireEnvironment
    );
    let result = job.assessment;
    if (assisted) {
      const { usage, ...decision } = await decide(syntheticGate, job.task);
      tokens += usage.input + usage.output;
      requests++;
      result = applyGateDecision(result, decision);
    }
    check("intent", result.intent === intent);
    check("outcome", result.outcome === outcome);
    check("abstentions", result.abstained);
    for (const [suffix, label] of [
      ["Clarification", "Needs clarification"],
      ["Ready", "Ready for triage"]
    ])
      if (outcome !== label) check("false" + suffix, result.outcome === label);
    const actual = Object.fromEntries(result.criteria.map((c) => [c.criterion, c.state]));
    const errors = [];
    for (const key of new Set([...Object.keys(criteria), ...Object.keys(actual)])) {
      check("criteria", criteria[key] === actual[key]);
      check(
        "applicability",
        (criteria[key] ?? "not applicable") === "not applicable"
          ? !actual[key] || actual[key] === "not applicable"
          : !!actual[key] && actual[key] !== "not applicable"
      );
      if (criteria[key] !== actual[key]) errors.push(key);
    }
    const missing = Object.keys(criteria).filter((k) => ["missing", "partial"].includes(criteria[k]));
    check("missingSet", String(missing.sort()) === String([...result.missing].sort()));
    for (const ref of result.criteria.flatMap((c) => c.references))
      check(
        "references",
        /^body:[1-9]\d*$/.test(ref) && !!source.body.split("\n")[Number(ref.slice(5)) - 1]?.trim()
      );
    if (errors.length || outcome !== result.outcome || result.intent !== intent)
      misses.push({ name, errors, expected: outcome, actual: result.outcome });
  }
  return {
    version: "readiness-eval/v1",
    assisted,
    metrics,
    misses,
    requests,
    tokens,
    ms: performance.now() - start
  };
}
if (import.meta.main)
  for (const mode of [false, true]) console.log(JSON.stringify(await evaluate(mode)));
