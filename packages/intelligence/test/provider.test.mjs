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
  await assert.rejects(run({ ...fake, invoke: async () => ({ value: [NaN], usage: {} }) },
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
      modelVersion: "gemini-snapshot", candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(value) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 8, totalTokenCount: 18 }
    });
  });
  const vector = await run(provider, { operation: "embed" });
  assert.equal(vector.usage.input, undefined);
  assert.match(calls[0][0], /gemini-embedding-2:embedContent/);
  assert.equal(calls[0][1].outputDimensionality, dimensions);
  const generation = await run(provider);
  assert.deepEqual(generation.usage, { input: 10, output: 8 });
  assert.equal(generation.resolvedModel, "gemini-snapshot");
  assert.match(calls[1][0], /gemini-3.5-flash-lite:generateContent/);
  assert.equal(calls[1][1].generationConfig.maxOutputTokens, 512);
  await assert.rejects(run(provider), { category: "transient" });
  assert.equal(calls.length, 3);
});

test("usage settlement trusts only complete bounded counts and preserves partial measurements", async () => {
  const { settleUsage, Failure } = await import("../dist/index.js");
  assert.deepEqual(settleUsage(100, { input: 5, output: 0 }), { inputTokens: 5, outputTokens: 0, chargedTokens: 5 });
  assert.deepEqual(settleUsage(100), { inputTokens: null, outputTokens: null, chargedTokens: 100 });
  assert.equal(settleUsage(100, { output: 110 }).chargedTokens, 110);
  assert.equal(settleUsage(100, { input: 100000000, output: 100000000 }).chargedTokens, 200000000);
  for (const input of [-1, 0.1, Infinity, NaN, 100000001, 2 ** 31, "1", null]) {
    const usage = { input, output: 5 };
    assert.deepEqual(settleUsage(100, usage), { inputTokens: null, outputTokens: 5, chargedTokens: 100 });
    assert.deepEqual(new Failure("invalid", usage).usage, { output: 5 });
    const provider = { ...fake, invoke: async (...args) => ({ ...await fake.invoke(...args), usage }) };
    assert.deepEqual((await run(provider)).usage, { output: 5 });
    assert.deepEqual((await run(provider, { operation: "embed" })).usage, { output: 5 });
  }
});

test("dimension mismatches report only expected and received lengths", async () => {
  for (const size of [1, 767, 769, 1536]) {
    await assert.rejects(run({ ...fake, invoke: async () => ({
      value: Array(size).fill(123.456), usage: { input: 12 }
    }) }, { operation: "embed" }), { category: "dimension_mismatch",
      message: "Expected 768 embedding dimensions, received " + size + ".", usage: { input: 12 } });
  }
});
