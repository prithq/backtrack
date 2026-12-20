import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog } from "@backtrack/shared";
import { decide, hosted, fake, previewTask, decisionCorpus, infer } from "../dist/index.js";

const task = {
  ...previewTask("Synthetic reports", "2"),
  questions: [
    { kind: "binary", criteria: "Are steps present?" },
    { kind: "choice", criteria: "Relationship?", options: ["related", "distinct"] },
    { kind: "rubric", criteria: "Readiness?", options: ["missing", "partial", "ready"] }
  ]
};
const provider = name => hosted(name, "synthetic", { decide: catalog[name].decide });
const jevResponse = {
  model: "jev-1.16.0", usage: { input_tokens: 44, output_tokens: 11 },
  answers: {
    q0: { type: "noul", noul: 0.25 },
    q1: { type: "choice", choice: "o1", confidence: 0.6, probabilities: { o0: 0.2, o1: 0.7, abstain: 0.1 } },
    q2: { type: "score", score: 1.7, confidence: 0.55, legend: { 0: "missing", 1: "partial", 2: "ready" },
      probabilities: { 0: 0.1, 1: 0.1, 2: 0.8 } }
  }
};
test("Jev sends one authenticated request with named questions and preserves probability semantics", async t => {
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json(jevResponse));
  const result = await decide(provider("jev"), task);
  const [url, init] = mock.mock.calls[0].arguments;
  assert.equal(url, "https://api.typesafe.ai/v1/systemone");
  assert.equal(init.headers.Authorization, "Bearer synthetic");
  assert.ok(init.signal instanceof AbortSignal);
  const body = JSON.parse(init.body);
  assert.deepEqual(Object.values(body.questions).map(q => q.type), ["noul", "choice", "score"]);
  assert.deepEqual(body.questions.q2.criteria, task.questions[2].options);
  assert.equal(result.answers[0].probabilityYes, 0.25);
  assert.equal(result.answers[1].answer, "distinct");
  assert.equal(result.answers[2].expectedScore, 1.7);
  assert.equal(result.usage.input, 44);
  assert.deepEqual(result.sources, task.sources);
});
test("rejects invalid Jev answers, missing questions and invalid distributions", async t => {
  const bad = structuredClone(jevResponse);
  t.mock.method(globalThis, "fetch", async () => Response.json(bad));
  bad.answers.q0.noul = 2;
  await assert.rejects(decide(provider("jev"), task), { category: "invalid" });
  bad.answers.q0.noul = 0.2;
  bad.answers.q1.probabilities.o1 = 0.1;
  await assert.rejects(decide(provider("jev"), task), { category: "invalid" });
  delete bad.answers.q1;
  await assert.rejects(decide(provider("jev"), task), { category: "invalid" });
});
test("no automatic fallback on Jev errors or unsupported capabilities", async t => {
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 429 }));
  await assert.rejects(decide(provider("jev"), task), { category: "transient" });
  assert.throws(() => hosted("anthropic", "fixture", { embed: "no" }));
  assert.throws(() => hosted("jev", "fixture", { generate: "jev-latest" }));
  await assert.rejects(decide(fake, { ...task, questions: [] }), { category: "input" });
  assert.equal(mock.mock.callCount(), 1);
});
for (const name of ["openai", "gemini", "openrouter", "anthropic"]) {
  test(name + " structured decisions use exact labels or abstain without probabilities", async t => {
    const text = JSON.stringify({ answers: [{ answer: "yes" }, { answer: null }, { answer: "partial" }] });
    const mock = t.mock.method(globalThis, "fetch", async () => Response.json(name === "anthropic"
      ? { type: "message", role: "assistant", id: "fixture", model: catalog[name].decide,
          stop_reason: "end_turn", content: [{ type: "text", text }], usage: { input_tokens: 20, output_tokens: 10 } }
      : name === "gemini" ? { candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 30 } }
      : { choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop", index: 0 }],
          usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 } }));
    const result = await decide(provider(name), task);
    assert.equal(result.resolvedModel, name === "anthropic" ? catalog[name].decide : null);
    assert.deepEqual(result.answers.map(a => a.answer), ["yes", null, "partial"]);
    assert.equal(result.answers[1].status, "abstained");
    assert.ok(result.answers.every(a => a.probabilities === null));
    assert.equal(mock.mock.callCount(), 1);
    if (name === "openrouter") {
      const [url, init] = mock.mock.calls[0].arguments;
      assert.match(url, /^https:\/\/openrouter.ai\/api\/v1\/chat\/completions/);
      assert.equal(JSON.parse(init.body).provider.allow_fallbacks, false);
    }
  });
}
test("rejects invented confidence and labels and handles synthetic abstention", async () => {
  for (const answer of [{ answer: "maybe" }, { answer: "yes", confidence: 0.99 }]) {
    await assert.rejects(decide({ ...fake, invoke: async () => ({
      value: { answers: [answer] }, usage: {}
    }) }, previewTask("test", "1")), { category: "invalid" });
  }
  for (const { task: fixture, expected } of decisionCorpus) {
    assert.ok(!("expected" in fixture));
    const question = fixture.questions[0];
    if (expected && question.kind !== "binary") assert.ok(question.options.includes(expected));
    assert.equal((await decide(fake, fixture)).answers[0].status, "abstained");
  }
});
test("OpenAI embedding requests explicitly limit dimensions", async t => {
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({
    model: "embedding-snapshot", data: [{ embedding: Array(768).fill(1), index: 0 }], usage: { prompt_tokens: 3, total_tokens: 3 }
  }));
  const result = await infer(hosted("openai", "fixture", { embed: catalog.openai.embed }),
    { operation: "embed", source: "test", text: "preview", maxOutput: 1 }, 1000, 4096);
  assert.equal(JSON.parse(mock.mock.calls[0].arguments[1].body).dimensions, 768);
  assert.equal(result.usage.input, 3);
  assert.equal(result.resolvedModel, "embedding-snapshot");
});

test("Jev Choice supports abstention and keeps provider probability metadata", async t => {
  const raw = structuredClone(jevResponse);
  raw.answers.q1.choice = "abstain";
  raw.answers.q1.probabilities = { o0: 0.1, o1: 0.2, abstain: 0.7 };
  t.mock.method(globalThis, "fetch", async () => Response.json(raw));
  const answer = (await decide(provider("jev"), task)).answers[1];
  assert.equal(answer.status, "abstained");
  assert.equal(answer.answer, null);
  assert.equal(answer.probabilities.abstain, 0.7);
});

test("Jev accepts ten Score levels and rejects eleven and twelve before dispatch", async t => {
  const levels = Array.from({ length: 12 }, (_, i) => "level " + i);
  const rubric = n => ({ ...task, questions: [{ kind: "rubric", criteria: "Rate", options: levels.slice(0, n) }] });
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({
    ...jevResponse, answers: { q0: { type: "score", score: 0, confidence: null,
      legend: { ...levels.slice(0, 10) }, probabilities: { ...[1, ...Array(9).fill(0)] } } }
  }));
  await decide(provider("jev"), rubric(10));
  for (const n of [11, 12]) {
    await assert.rejects(decide(provider("jev"), rubric(n)), { category: "input", message: /10 rubric/, usage: {} });
    assert.equal((await decide(fake, rubric(n))).answers.length, 1);
  }
  assert.equal(mock.mock.callCount(), 1);
});

test("Choice requires a maximum, including abstention, and allows numerical ties", async t => {
  const raw = structuredClone(jevResponse);
  const choice = raw.answers.q1;
  t.mock.method(globalThis, "fetch", async () => Response.json(raw));
  for (const selected of ["o0", "abstain"]) {
    choice.choice = selected;
    await assert.rejects(decide(provider("jev"), task), { category: "invalid" });
  }
  choice.probabilities = { o0: 0.4, o1: 0.2, abstain: 0.4 };
  assert.equal((await decide(provider("jev"), task)).answers[1].status, "abstained");
  choice.choice = "o0";
  choice.probabilities.o0 -= 1e-10;
  assert.equal((await decide(provider("jev"), task)).answers[1].answer, "related");
  choice.probabilities = { o0: 0.3, o1: 0.2, abstain: 0.5 };
  await assert.rejects(decide(provider("jev"), task), { category: "invalid" });
});

test("Jev keeps valid answers and only usable measured counts", async t => {
  const raw = structuredClone(jevResponse);
  t.mock.method(globalThis, "fetch", async () => Response.json(raw));
  raw.usage.output_tokens = -1;
  assert.deepEqual((await decide(provider("jev"), task)).usage, { input: 44 });
  delete raw.usage;
  assert.deepEqual((await decide(provider("jev"), task)).usage, {});
});

test("structured decisions preserve reported snapshots without trusting aliases or echoed keys", async t => {
  let model = "gpt-4o-mini-2024-07-18";
  t.mock.method(globalThis, "fetch", async () => Response.json({
    model, choices: [{ message: { role: "assistant", content: '{"answers":[{"answer":"yes"}]}' },
      finish_reason: "stop", index: 0 }]
  }));
  const run = () => decide(provider("openai"), previewTask("fixture", "1"));
  const result = await run();
  assert.equal(result.model, "gpt-4o-mini");
  assert.equal(result.resolvedModel, model);
  model = "synthetic";
  assert.equal((await run()).resolvedModel, null);
  model = undefined;
  assert.equal((await run()).resolvedModel, null);
});
