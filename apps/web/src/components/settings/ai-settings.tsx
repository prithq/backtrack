"use client";

import { useEffect, useRef, useState } from "react";
import {
  catalog,
  compatible,
  operations,
  providerNames,
  providers,
  type AISettings,
  type ChangeAI,
  type Hosted,
  type Operation,
  type Selection
} from "@backtrack/shared";
import { Button } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { apiFetch, ApiError } from "@/lib/api/client";
import { keysAfterSelection, pendingRevocations } from "@/lib/ai-key-changes";
import { workspacePath } from "@/lib/api/paths";

const labels = { embed: "Embeddings", decide: "Decisions", generate: "Generation" };
const descriptions = {
  embed: "Find contributions with similar meaning.",
  decide: "Assess a question against criteria, such as whether a report includes steps to reproduce.",
  generate: "Summarize evidence and draft explanations."
};
const field =
  "mt-1 block min-h-10 w-full min-w-0 max-w-full rounded-sm border border-rule-strong bg-paper px-2 text-xs text-ink disabled:bg-paper-sunk";
const checkbox = "size-4 shrink-0 accent-ink";
const modes = { disabled: "Disabled", byok: "Bring your own API key", managed: "Backtrack managed AI" };

function draft(data: AISettings): ChangeAI {
  return {
    revision: data.revision,
    mode: data.mode,
    consent: data.consent,
    keys: {},
    requests: Math.min(data.requests, data.ceilings.requests),
    tokens: Math.min(data.tokens, data.ceilings.tokens),
    capabilities: data.capabilities
  };
}

export function IntelligenceSettings({
  organizationId,
  canManage
}: {
  organizationId: string;
  canManage: boolean;
}) {
  const [data, setData] = useState<AISettings>();
  const [form, setForm] = useState<ChangeAI>();
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const message = useRef<HTMLDivElement>(null);
  const path = workspacePath(organizationId) + "/ai";

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<AISettings>(path, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) {
          setData(value);
          setForm(draft(value));
          setError("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("AI settings could not be loaded.");
      });
    return () => controller.abort();
  }, [path, refresh]);

  function feedback(text: string) {
    setError(text);
    setSaved(!text);
    requestAnimationFrame(() => message.current?.focus());
  }
  function edit(change: Partial<ChangeAI>) {
    setForm((current) => current && { ...current, ...change });
    setDirty(true);
    setSaved(false);
    setError("");
  }

  function select(op: Operation, selection?: Selection) {
    if (!form) return;
    const capabilities = { ...form.capabilities };
    const keys = keysAfterSelection(form.keys, op, selection);
    if (selection) capabilities[op] = selection;
    else delete capabilities[op];
    edit({ capabilities, keys, consent: false });
  }

  async function save(input: ChangeAI, pending: ChangeAI["keys"] = {}) {
    if (!data || busy) return;
    if (input.mode !== "disabled") {
      if (!Object.keys(input.capabilities).length) return feedback("Enable at least one capability.");
      for (const op of operations) {
        const s = input.capabilities[op];
        if (!s) continue;
        if (!compatible(op, s)) return feedback("Check the model for " + labels[op] + ".");
        if (s.credential) {
          const key = input.keys[s.credential];
          if (key === null || (key?.provider ?? data.credentials[s.credential]) !== s.provider)
            return feedback("Provide a compatible API key for " + labels[op] + ".");
        }
      }
      if (!input.consent) return feedback("Confirm data processing before saving.");
    }
    setBusy(true);
    try {
      const next = await apiFetch<AISettings>(path, { method: "PUT", body: input });
      setDirty(Object.keys(pending).length > 0);
      setData(next);
      setForm({ ...draft(next), keys: pending });
      feedback("");
    } catch (e) {
      feedback(
        e instanceof ApiError
          ? e.message
          : "Could not save AI settings. Check your connection and try again."
      );
    } finally {
      setBusy(false);
    }
  }

  const enabled = form && form.mode !== "disabled";
  const managed = form?.mode === "managed";
  const credentials = data ? operations.filter((op) => data.credentials[op]) : [];
  const editable = canManage && !!data?.available;
  const recipients = [
    ...new Set(
      operations
        .map((op) => form?.capabilities[op]?.provider)
        .filter((p): p is Hosted => !!p)
        .map((p) => providerNames[p])
    )
  ];
  const disable = () =>
    data && form && save(
      { ...draft(data), mode: "disabled", capabilities: {}, consent: false },
      pendingRevocations(form.keys)
    );

  return (
    <section
      id="intelligence"
      className="mt-8 min-w-0 scroll-mt-20 text-xs leading-5 text-ink-soft"
      aria-labelledby="ai-heading"
    >
      <SectionHeading
        id="ai-heading"
        title="AI intelligence"
        description="Choose how Backtrack can help with maintenance. Built-in rules and evidence always work without AI."
        aside={
          data &&
          (dirty
            ? "Unsaved changes"
            : data.status === "disabled"
              ? "Disabled"
              : data.status === "unavailable"
                ? "Unavailable"
                : "Saved · connection unverified")
        }
      />
      {!data || !form ? (
        error ? (
          <div role="alert" className="mt-3">
            {error} <Button onClick={() => setRefresh((n) => n + 1)}>Retry</Button>
          </div>
        ) : (
          <p className="py-3" role="status">
            Loading AI settings…
          </p>
        )
      ) : (
        <form
          className="min-w-0"
          onSubmit={(event) => {
            event.preventDefault();
            void save(form);
          }}
        >
          {!canManage && (
            <p className="pt-3">Only workspace owners and admins can change these settings.</p>
          )}
          {!data.available && <p className="pt-3">External AI is disabled on this deployment.</p>}
          {data.available && !data.storage && (
            <p className="pt-3">Workspace key storage is unavailable.</p>
          )}
          <fieldset disabled={busy || !canManage} className="min-w-0">
            <div className="grid items-center gap-2 border-b border-rule py-4 md:grid-cols-[1fr_minmax(14rem,20rem)]">
              <label htmlFor="ai-mode" className="font-medium text-ink">
                Operating mode
              </label>
              <select
                id="ai-mode"
                className={field}
                disabled={!editable}
                value={form.mode}
                onChange={(e) =>
                  edit({
                    mode: e.target.value as ChangeAI["mode"],
                    consent: false,
                    keys: pendingRevocations(form.keys),
                    capabilities: {}
                  })
                }
              >
                <option value="disabled">{modes.disabled}</option>
                <option value="byok" disabled={!data.storage}>
                  {modes.byok}
                </option>
                {(Object.keys(data.managed).length > 0 || managed) && (
                  <option value="managed">{modes.managed}</option>
                )}
              </select>
            </div>
            {enabled &&
              operations.map((op) => {
                const s = form.capabilities[op];
                const choices = providers.filter((p) => catalog[p][op]);
                const defaultSelection = (provider: Hosted): Selection => ({
                  provider,
                  model: catalog[provider][op]!,
                  credential: op
                });
                const initial = managed ? data.managed[op] : defaultSelection(choices[0]);
                const own = s && data.credentials[op] === s.provider && form.keys[op] !== null;
                return (
                  <fieldset key={op} disabled={!editable} className="min-w-0 border-b border-rule py-4">
                    <legend className="sr-only">{labels[op]}</legend>
                    <label className="flex items-start gap-2 font-medium text-ink">
                      <input
                        className={checkbox + " mt-0.5"}
                        type="checkbox"
                        checked={!!s}
                        disabled={!initial && !s}
                        onChange={(e) => select(op, e.target.checked ? initial : undefined)}
                      />
                      {labels[op]}
                    </label>
                    <p className="ml-6 mt-0.5">
                      {descriptions[op]} {!initial && !s && "Unavailable in managed mode."}
                    </p>
                    {s && (
                      <div className="mt-3 min-w-0 space-y-2 md:ml-6">
                        {managed ? (
                          <p>
                            {providerNames[s.provider]} · <span className="break-all">{s.model}</span>
                          </p>
                        ) : (
                          <div className="grid min-w-0 gap-3 md:grid-cols-2">
                            <label className="min-w-0">
                              {labels[op]} provider
                              <select
                                value={s.provider}
                                className={field}
                                onChange={(e) => select(op, defaultSelection(e.target.value as Hosted))}
                              >
                                {choices.map((p) => (
                                  <option key={p} value={p}>
                                    {providerNames[p]}
                                    {op === "decide"
                                      ? p === "jev"
                                        ? " · dedicated"
                                        : " · structured"
                                      : ""}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="min-w-0">
                              {labels[op]} model
                              <input
                                className={field}
                                value={s.model}
                                maxLength={120}
                                list={"models-" + op}
                                autoComplete="off"
                                onChange={(e) => select(op, { ...s, model: e.target.value })}
                              />
                              <datalist id={"models-" + op}>
                                <option value={catalog[s.provider][op]} />
                              </datalist>
                            </label>
                            <label className="min-w-0">
                              {labels[op]} credential
                              <select
                                className={field}
                                value={s.credential ?? op}
                                onChange={(e) =>
                                  select(op, { ...s, credential: e.target.value as Operation })
                                }
                              >
                                <option value={op}>{own ? "Saved key" : "Separate key"}</option>
                                {operations
                                  .filter(
                                    (k) =>
                                      k !== op &&
                                      (s.credential === k ||
                                        (form.keys[k] !== null &&
                                          (form.keys[k]?.provider ?? data.credentials[k]) ===
                                            s.provider))
                                  )
                                  .map((k) => (
                                    <option key={k} value={k}>
                                      Reuse {labels[k]} key
                                    </option>
                                  ))}
                              </select>
                            </label>
                            {s.credential === op && canManage && (
                              <label className="min-w-0">
                                {labels[op]} {own ? "replacement key (optional)" : "API key"}
                                <input
                                  className={field}
                                  type="password"
                                  autoComplete="new-password"
                                  maxLength={2048}
                                  disabled={!data.storage || form.keys[op] === null}
                                  placeholder={
                                    form.keys[op] === null ? "Cancel revocation to replace" :
                                    own ? "Leave blank to keep saved key" : "Synthetic key only"
                                  }
                                  value={form.keys[op]?.secret ?? ""}
                                  onChange={(e) => {
                                    const keys = { ...form.keys };
                                    if (e.target.value)
                                      keys[op] = { provider: s.provider, secret: e.target.value };
                                    else delete keys[op];
                                    edit({ keys });
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        )}
                        <p className="text-2xs text-ink-muted">
                          {data.status === "unavailable"
                            ? "Check configuration"
                            : saved ||
                                (JSON.stringify(data.capabilities[op]) === JSON.stringify(s) &&
                                  !form.keys[op])
                              ? "Connection unverified"
                              : "Pending changes"}{" "}
                          · Live testing is unavailable.
                        </p>
                      </div>
                    )}
                  </fieldset>
                );
              })}
            {credentials.length > 0 && canManage && (
              <details className="border-b border-rule py-3">
                <summary className="cursor-pointer font-medium text-ink">
                  Saved API keys ({credentials.length}) ↓
                </summary>
                <p className="mt-2">
                  Revoking removes the key from Backtrack when you save. Disable or reconfigure
                  capabilities using it first. Selecting Revoke clears any unsaved replacement.
                  Disable AI keeps saved keys and leaves revocations pending.
                </p>
                {credentials.map((slot) => (
                  <label key={slot} className="mt-2 flex items-center gap-2">
                    <input
                      type="checkbox"
                      className={checkbox}
                      checked={form.keys[slot] === null}
                      onChange={(e) => {
                        const keys = { ...form.keys };
                        if (e.target.checked) keys[slot] = null;
                        else delete keys[slot];
                        edit({ keys });
                      }}
                    />
                    Revoke {labels[slot]} key · {providerNames[data.credentials[slot]!]}
                  </label>
                ))}
              </details>
            )}
            {operations.some((op) => form.keys[op] === null) && (
              <p className="pt-2 text-rust">
                Unsaved revocations: {operations.filter((op) => form.keys[op] === null).map((op) => labels[op]).join(", ")}.
                Save AI settings to remove these keys or uncheck Revoke to cancel.
              </p>
            )}
            <div className="border-b border-rule py-3">
              <p className="font-medium text-ink">Usage today (UTC)</p>
              <p>
                {data.usage.requests} of {data.requests} requests · {data.usage.measured} measured +{" "}
                {data.usage.estimated} estimated tokens of {data.tokens}
              </p>
              {enabled && editable && (
                <details className="mt-2">
                  <summary className="cursor-pointer font-medium text-ink">Daily limits ↓</summary>
                  <div className="mt-2 grid gap-3 md:grid-cols-2">
                    {(["requests", "tokens"] as const).map((k) => (
                      <label key={k}>
                        Daily {k} (up to {data.ceilings[k]})
                        <input
                          className={field}
                          type="number"
                          min={0}
                          max={data.ceilings[k]}
                          required
                          value={form[k]}
                          onChange={(e) => edit({ [k]: Number(e.target.value) })}
                        />
                      </label>
                    ))}
                  </div>
                </details>
              )}
            </div>
            {enabled && (
              <div className="max-w-[76ch] py-3">
                <p className="font-medium text-ink">Data processing</p>
                <p>
                  Use synthetic keys and examples only. Backtrack sends no repository content. Providers
                  may retain inputs under different terms. Disable AI to withdraw consent and retain saved keys.
                </p>
                <label className="mt-2 flex items-start gap-2">
                  <input
                    className={checkbox + " mt-0.5"}
                    type="checkbox"
                    checked={form.consent}
                    disabled={!editable}
                    onChange={(e) => edit({ consent: e.target.checked })}
                  />
                  I allow {recipients.join(", ") || "the selected providers"} to process synthetic
                  examples for this workspace.
                </label>
              </div>
            )}
            {canManage && (data.available || data.mode !== "disabled" || credentials.length > 0) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button type="submit" variant="primary">
                  {busy ? "Saving…" : "Save AI settings"}
                </Button>
                {data.mode !== "disabled" && <Button onClick={disable}>Disable AI</Button>}
                {dirty && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setForm(draft(data));
                      setDirty(false);
                      setError("");
                    }}
                  >
                    Discard changes
                  </Button>
                )}
              </div>
            )}
          </fieldset>
          <div ref={message} tabIndex={-1} className="mt-2">
            {error && (
              <p role="alert" className="text-rust">
                {error}
              </p>
            )}
            {saved && (
              <p role="status">
                {enabled
                  ? "AI settings saved. Connections have not been tested."
                  : "AI disabled. Built-in maintenance rules remain active."}
              </p>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
