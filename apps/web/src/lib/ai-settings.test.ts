import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { catalog, compatible, operations, providers } from "@backtrack/shared";
import { IntelligenceSettings } from "../components/settings/ai-settings";

test("settings start without cached credentials or editable controls before authorization", () => {
  const html = renderToStaticMarkup(
    createElement(IntelligenceSettings, {
      organizationId: "synthetic",
      canManage: false
    })
  );
  assert.match(html, /Loading AI settings/);
  assert.doesNotMatch(html, /password|Save AI settings/);
});
test("suggestions follow the capability matrix and reject endpoints", () => {
  for (const provider of providers) {
    for (const op of operations) {
      const model = catalog[provider][op];
      if (model) assert.ok(compatible(op, { provider, model, credential: op }));
      assert.equal(compatible(op, { provider, model: "https://example.test", credential: null }), false);
    }
  }
  assert.equal(compatible("embed", { provider: "anthropic", model: "custom", credential: null }), false);
  assert.equal(
    compatible("generate", { provider: "openrouter", model: "openrouter/auto", credential: null }),
    false
  );
});

test("revocations survive capability edits, provider changes and mode switches", async () => {
  const { keysAfterSelection, pendingRevocations } = await import("./ai-key-changes");
  const keys = { decide: null, generate: { provider: "openai" as const, secret: "fixture" } };
  const selection = { provider: "openai", model: "gpt-4o-mini", credential: "decide" } as const;
  assert.deepEqual(keysAfterSelection(keys, "decide"), keys);
  assert.deepEqual(keysAfterSelection(keys, "decide", selection), keys);
  assert.deepEqual(keysAfterSelection(keys, "generate", selection), { decide: null });
  assert.deepEqual(pendingRevocations(keys), { decide: null });
  assert.deepEqual(pendingRevocations({}), {});
  assert.equal(keys.generate.secret, "fixture");
});
