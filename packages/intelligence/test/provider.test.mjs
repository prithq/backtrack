import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fake, fixtures, gemini, infer, dimensions } from "../dist/index.js";

const request = { operation: "generate", source: "preview@1", text: fixtures[1], maxOutput: 512 };
const run = (provider, changes = {}) => infer(provider, { ...request, ...changes }, 1000, 2048);

test("stable fake provenance, references and dimensions", async () => {
  const result = await run(fake);
  assert.deepEqual(await run(fake), result);
  assert.equal(result.finding.provider, "fake");
  assert.equal(result.finding.certainty, "inferred");
  const a = await run(fake, { operation: "embed" });
  assert.equal(a.embedding.length, dimensions);
  assert.deepEqual(a, await run(fake, { operation: "embed" }));
  assert.notDeepEqual(a, await run(fake, { operation: "embed", text: fixtures[2] }));
});

test("reject unsupported references, forged provenance and malformed output", async () => {
  const { value } = await fake.invoke(request, new AbortController().signal);
  for (const change of [{ sources: ["other"] }, { evidence: ["other"] },
    { provider: "hosted" }, { confidence: 1 }, { summary: " " }, { conclusion: null }]) {
    await assert.rejects(run({ ...fake, invoke: async () => ({
      value: { ...value, ...change }, usage: { input: 12 }
    }) }), { category: "invalid", usage: { input: 12 } });
  }
  await assert.rejects(run({ ...fake, invoke: async () => ({ value: [0], usage: {} }) },
    { operation: "embed" }), { category: "invalid" });
});

test("limits, timeout, cancellation and sanitized errors", async () => {
  const slow = { ...fake, invoke: (_, signal) => delay(1000, null, { signal }) };
  await assert.rejects(infer(slow, request, 5, 2048), { category: "timeout" });
  await assert.rejects(infer(slow, request, 100, 2048, AbortSignal.abort()), { category: "cancelled" });
  await assert.rejects(infer(fake, request, 100, 1), { category: "input" });
  await assert.rejects(run({ ...fake, invoke: async () => { throw Error("sensitive"); } }),
    { message: "provider" });
});

test("Google SDK uses configured models, bounded generation and no hidden retries", async t => {
  const provider = gemini("fixture-only", { generate: "gemini-3.5-flash-lite", embed: "gemini-embedding-2" });
  const calls = [];
  const { value } = await fake.invoke(request, new AbortController().signal);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([String(url), JSON.parse(options.body)]);
    if (calls.length > 2) return Response.json({ error: { message: "busy" } }, { status: 503 });
    return Response.json(calls.length === 1 ? {
      embedding: { values: Array(dimensions).fill(1) }
    } : {
      candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(value) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 8, totalTokenCount: 18 }
    });
  });
  const vector = await run(provider, { operation: "embed" });
  assert.equal(vector.usage.input, undefined);
  assert.match(calls[0][0], /gemini-embedding-2:embedContent/);
  assert.equal(calls[0][1].outputDimensionality, dimensions);
  assert.deepEqual((await run(provider)).usage, { input: 10, output: 8 });
  assert.match(calls[1][0], /gemini-3.5-flash-lite:generateContent/);
  assert.equal(calls[1][1].generationConfig.maxOutputTokens, 512);
  await assert.rejects(run(provider), { category: "transient" });
  assert.equal(calls.length, 3);
});
