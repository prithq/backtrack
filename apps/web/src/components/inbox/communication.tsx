"use client";

import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { workspacePath } from "@/lib/api/paths";
import { route } from "@/lib/navigation";
import { replyLabels, sections, writingStatus, draftView, type LocalEdit } from "@/lib/communication";

type Props = {
  workspace: string;
  slug: string;
  evidenceKey?: string;
  repository?: string;
  number?: number;
};
type Reading = {
  state: string;
  checkedAt?: string;
  canGenerate: boolean;
  eligible?: boolean;
  replacement?: boolean;
  recoverable?: boolean;
  budgetBlocked?: boolean;
  intents?: string[];
  snapshot?: {
    partial: boolean;
    truncated: boolean;
    counts: {
      projects: number;
      contributions: number;
      assessed: number;
      attention: number;
      clarification: number;
    };
    priorities: {
      ref: string;
      section: string;
      evidence: {
        repositoryId: string;
        title: string;
        kind: string;
        number: number;
        revision: number;
        severity?: string;
        reason?: string;
        missing: string[];
        feedback?: string;
        conflict: boolean;
        relation?: { other: number; outcome: string; confirmed: boolean };
      };
    }[];
  };
  output?: { limitation: string; items: { text: string; ref: string }[] };
  provenance?: { generatedAt: string; model: string; execution: string; compatibility: string };
};
function Editor({
  draft,
  setDraft,
  canCopy
}: {
  draft: string;
  setDraft: (text: string) => void;
  canCopy: boolean;
}) {
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      setMessage("Copied to clipboard.");
    } catch {
      setMessage("Select the draft and copy manually.");
    }
  }
  return (
    <>
      <label className="block font-medium">
        Reply draft
        <textarea
          className="field mt-2 block w-full min-w-0 resize-y text-base"
          rows={5}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setMessage("");
          }}
        />
      </label>
      <p className="text-ink-muted">
        Edits stay in this view. Copy before leaving or changing intent. Nothing is posted.
      </p>
      <Button disabled={!canCopy} onClick={copy}>
        Copy draft
      </Button>
      <span role="status" className="ml-2">
        {canCopy && message}
      </span>
    </>
  );
}
export function Communication(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="my-3 min-w-0 border-y border-rule py-3 text-sm [overflow-wrap:anywhere]"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer text-base font-medium">
        {props.number ? "Draft a reply" : props.repository ? "Project briefing" : "Workspace briefing"}{" "}
        <span className="text-sm font-normal text-ink-muted">· Synthetic preview</span>
      </summary>
      {open && (
        <Panel key={JSON.stringify([props.workspace, props.repository, props.number])} {...props} />
      )}
    </details>
  );
}
function Panel({ workspace, slug, repository, number, evidenceKey }: Props) {
  const [intent, setIntent] = useState("acknowledge");
  const [data, setData] = useState<Reading>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [edit, setEdit] = useState<LocalEdit>();
  const [checkedKey, setCheckedKey] = useState<string>();
  const active = useRef<AbortController | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const path = workspacePath(workspace) + "/communication";
  const params =
    number && repository
      ? { kind: "reply", repositoryId: repository, number: String(number), intent }
      : repository
        ? { kind: "repository", repositoryId: repository }
        : { kind: "workspace" };
  const query = new URLSearchParams(Object.entries(params)).toString();
  useEffect(() => {
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    apiFetch<Reading>(path + "?" + query, { signal: controller.signal })
      .then((r) => {
        if (controller.signal.aborted) return;
        setData(r);
        setCheckedKey(evidenceKey);
        setError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => active.current?.abort();
  }, [path, query, evidenceKey]);
  async function update(generate: boolean) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const result = await apiFetch<Reading>(generate ? path : path + "?" + query, {
        ...(generate ? { method: "POST" as const, body: params } : {}),
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      setData(result);
      setCheckedKey(evidenceKey);
      setError(false);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        status.current?.focus();
      }
    }
  }
  const verified = !busy && !error && checkedKey === evidenceKey;
  const generation =
    number && data?.state === "complete" && data.output && data.provenance
      ? {
          identity: JSON.stringify([
            path,
            query,
            data.provenance.compatibility,
            data.provenance.execution
          ]),
          text: data.output.items[0].text
        }
      : undefined;
  const draft = draftView(edit, generation, verified);
  const s = data?.snapshot,
    c = s?.counts;
  const reply = !!number;
  return (
    <div className="mt-3 min-w-0 space-y-3 leading-6">
      <p className="text-ink-muted">Fixed examples only. No live GitHub content or destinations.</p>
      {c && s && (
        <p>
          {!reply && (
            <>
              {c.projects} {c.projects === 1 ? "project" : "projects"} · {c.contributions} samples ·{" "}
              {c.attention} need attention · {c.clarification} clarification findings
              <br />
            </>
          )}
          {c.assessed} of {c.contributions} assessed. {s.partial ? "Partial evidence. " : ""}
          {s.truncated ? "First three fixture projects only. " : ""}Missing comparisons are inconclusive.
        </p>
      )}
      {reply && (
        <label className="block">
          Reply intent
          <select
            className="field mt-1 block w-full min-w-0 max-w-full"
            value={intent}
            disabled={busy}
            onChange={(e) => {
              setBusy(true);
              active.current?.abort();
              setEdit(undefined);
              setIntent(e.target.value);
              setData(undefined);
              setError(false);
            }}
          >
            {[...new Set([intent, ...(data?.intents ?? [])])].map((i) => (
              <option key={i} value={i}>
                {replyLabels[i]}
              </option>
            ))}
          </select>
        </label>
      )}
      <p role="status" tabIndex={-1} ref={status}>
        {busy
          ? "Checking request…"
          : error
            ? "Couldn’t verify the latest state. Refresh before continuing."
            : !verified
              ? "Checking evidence…"
              : data && writingStatus(data.state)}
        {verified &&
          data?.replacement &&
          " The previous execution was charged. Generating again uses new budget."}
        {verified && data?.budgetBlocked && " Daily budget exhausted."}
      </p>
      <div className="flex flex-wrap gap-2">
        {!error && data?.canGenerate && data.eligible && (
          <Button variant="primary" disabled={busy} onClick={() => update(true)}>
            {data.replacement
              ? "Generate again"
              : data.recoverable
                ? "Resubmit unspent request"
                : reply
                  ? "Generate draft"
                  : "Generate briefing"}
          </Button>
        )}
        <Button disabled={busy} onClick={() => update(false)}>
          {reply ? "Refresh draft" : "Refresh briefing"}
        </Button>
      </div>
      {draft.changed && (
        <p role="status">
          Your local edits belong to a previous result and are hidden.
          {generation && verified && (
            <Button onClick={() => setEdit(undefined)}>Discard edits and use new draft</Button>
          )}
        </p>
      )}
      {generation && draft.text !== undefined && (
        <Editor
          key={generation.identity}
          draft={draft.text}
          canCopy={draft.canCopy}
          setDraft={(text) =>
            setEdit(text === generation.text ? undefined : { identity: generation.identity, text })
          }
        />
      )}
      {verified && data?.state === "complete" && data.output && s && (
        <>
          {s.priorities.map(({ evidence: e, ref, section }, i) => (
            <div className="border-t border-rule pt-3" key={ref}>
              {!reply && (
                <>
                  <p className="font-medium">
                    {sections[section]}
                    {e.severity ? " · " + e.severity : ""}
                  </p>
                  <p>{data.output!.items[i].text}</p>
                </>
              )}
              <details className="mt-1 text-ink-muted">
                <summary className="cursor-pointer">
                  {e.kind === "pull" ? "PR" : "Issue"} #{e.number} · {e.title}
                </summary>
                <p>
                  {!repository && <span>Fixture project {e.repositoryId.slice(-6)} · </span>}Revision{" "}
                  {e.revision}
                  {e.feedback ? " · Gate feedback " + e.feedback : ""}
                </p>
                {e.reason && <p>{e.reason}</p>}
                {e.conflict && <p>Opposing reproduction claims.</p>}
                {!!e.missing.length && <p>Missing or partial fields · {e.missing.join(", ")}</p>}
                {e.relation && (
                  <p>
                    {e.relation.confirmed ? "Confirmed" : "Possible"} {e.relation.outcome} · #
                    {e.relation.other}
                  </p>
                )}
                {!reply && (
                  <>
                    <Link className="mr-3 underline" href={route.repository(slug, "fixture-repo")}>
                      Project
                    </Link>
                    <Link
                      className="underline"
                      href={
                        route.insights(slug) +
                        "?project=" +
                        encodeURIComponent(e.repositoryId) +
                        "#sample-" +
                        e.number
                      }
                    >
                      Inspect contribution
                    </Link>
                  </>
                )}
              </details>
            </div>
          ))}
          <p className="text-ink-muted">{data.output.limitation}</p>
          {data.provenance && (
            <details className="text-ink-muted">
              <summary className="cursor-pointer">Generation details</summary>
              <p>
                {data.provenance.model} · {new Date(data.provenance.generatedAt).toLocaleString()}
              </p>
              <p>Checked {new Date(data.checkedAt!).toLocaleString()}</p>
            </details>
          )}
        </>
      )}
    </div>
  );
}
