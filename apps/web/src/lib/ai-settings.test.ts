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
