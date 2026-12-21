"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { repositoryPath } from "@/lib/api/paths";
import { route } from "@/lib/navigation";
import { readiness } from "@/lib/gate";

type Props = {
  workspace: string;
  repository: string;
  name: string;
  slug: string;
  mode?: "today" | "project";
};
type Row = {
  source: {
    kind: string;
    number: number;
    revision: number;
    title: string;
    body: string | null;
    label: string;
  };
  id: string | null;
  completed: string;
  feedback?: string;
  reviewedAt?: string;
  status: string;
  failure?: string;
  eligible: boolean;
  relationships: { other: number; feedback?: string; outcome: string }[];
  assessment: null | {
    outcome: string;
    intent: string;
    next: string;
    coverage: string;
    version: string;
    criteria: { criterion: string; state: string; references: string[] }[];
    decision: { model: string; version: string; answers: { criteria: string; answer: string | null }[] };
  };
};
type Reading = {
  state: string;
  canReview: boolean;
  rows?: Row[];
  semanticCoverage: number;
  requireEnvironment: boolean;
  budget: { decisionAvailable: boolean; requests: number; requestLimit: number };
};
const messages: Record<string, string> = {
  unavailable: "No eligible samples for this project. Repository processing is unavailable.",
  disabled: "AI is off. Sample assessments are disabled.",
  decisions: "Offline decisions are unavailable for this configuration."
};
const states: Record<string, string> = {
  idle: "Not requested",
  PENDING: "Queued",
  RUNNING: "Assessing",
  FAILED: "Assessment failed",
  CANCELLED: "Cancelled",
  STALE: "Outdated assessment excluded"
};

export function Gate({ workspace, repository, name, slug, mode }: Props) {
  const path = repositoryPath(workspace, repository) + "/gate";
  const [data, setData] = useState<Reading>();
  const [filter, setFilter] = useState("");
  const [progress, setProgress] = useState("Loading readiness…");
  const [error, setError] = useState("");
  const status = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<Reading>(path, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Couldn’t load readiness.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setProgress("");
      });
    return () => controller.abort();
  }, [path]);
  async function update(body?: Record<string, unknown>) {
    if (progress) return;
    setProgress(body ? "Saving request…" : "Refreshing…");
    setError("");
    try {
      setData(await apiFetch<Reading>(path, body ? { method: "POST", body } : {}));
      if (body?.gate !== "review") {
        setFilter("");
        status.current?.focus();
      }
    } catch {
      setError("Couldn’t confirm the latest state. Refresh before trying again.");
    } finally {
      setProgress("");
    }
  }
  const rows = data?.rows ?? [];
  const { covered, counts, attention } = readiness(rows);
  const href = route.insights(slug) + "?project=" + encodeURIComponent(repository) + "#gate";
  if (mode) {
    if (!rows.length || (mode === "today" && !attention)) return null;
    return (
      <Link className="my-3 block text-sm font-medium underline [overflow-wrap:anywhere]" href={href}>
        {name} ·{" "}
        {mode === "today"
          ? "Review " + attention + " sample judgment " + (attention === 1 ? "call" : "calls")
          : "Sample readiness · " + covered + " of " + rows.length + " assessed"}
      </Link>
    );
  }
  const visible = rows.filter((row) => !filter || row.assessment?.outcome === filter);
  const pending = rows.filter((r) => ["PENDING", "RUNNING"].includes(r.status)).length;
  const eligible = rows.filter((r) => r.eligible);
  return (
    <section
      id="gate"
      aria-label="Contribution readiness"
      className="my-6 min-w-0 scroll-mt-20 text-sm [overflow-wrap:anywhere]"
    >
      <h2 className="text-lg font-semibold">Contribution readiness</h2>
      <p className="my-1 text-ink-muted">
        Synthetic examples only. No GitHub content is analyzed or changed.
      </p>
      <p ref={status} tabIndex={-1} role="status" className="my-3 font-medium">
        {progress ||
          (data?.rows
            ? covered +
              " of " +
              rows.length +
              " assessed" +
              (covered < rows.length ? " · Partial coverage" : "") +
              (pending ? " · " + pending + " pending. Refresh to check progress." : "")
            : messages[data?.state ?? ""])}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {data?.canReview && eligible.length > 0 && data.budget.decisionAvailable && (
          <Button variant="primary" disabled={!!progress} onClick={() => update({ gate: "assess" })}>
            {eligible.some((r) => r.failure) ? "Resubmit eligible samples" : "Assess samples"} (
            {eligible.length})
          </Button>
        )}
        <Button disabled={!!progress} onClick={() => update()}>
          Refresh
        </Button>
        {covered > 0 && (
          <select
            aria-label="Readiness outcome"
            className="field w-auto min-w-0 max-w-full"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All samples ({rows.length})</option>
            {counts.map((c) => (
              <option key={c.label} value={c.label}>
                {c.label} ({c.count})
              </option>
            ))}
          </select>
        )}
      </div>
      {data?.rows && (
        <>
          {!data.budget.decisionAvailable && (
            <p className="mt-2">Daily budget exhausted. Check again after UTC rollover.</p>
          )}
          <details className="my-4 text-ink-muted">
            <summary className="cursor-pointer">Project requirements and budget</summary>
            <p className="my-2">
              Bug reports require observed and expected behavior, reproduction steps
              {data.requireEnvironment ? " and environment details" : ""}. Workspace usage is{" "}
              {data.budget.requests} of {data.budget.requestLimit} daily requests. Token limits also
              apply.
            </p>
            {data.canReview && (
              <Button
                disabled={!!progress}
                onClick={() => update({ gate: "profile", requireEnvironment: !data.requireEnvironment })}
              >
                {data.requireEnvironment ? "Make environment optional" : "Require environment for bugs"}
              </Button>
            )}
            <p className="mt-2">
              Changing requirements excludes incompatible assessments. Run samples separately.
            </p>
          </details>
          {!visible.length && <p>No samples match this outcome.</p>}
          {visible.map(({ source, assessment: a, ...r }) => (
            <details key={source.number} className="border-t border-rule py-3">
              <summary className="cursor-pointer leading-6">
                <span className="text-ink-muted">
                  {source.kind === "pull" ? "PR" : "Issue"} #{source.number} ·{" "}
                </span>
                <strong className="font-medium">{source.title}</strong>
                <span className="block text-ink-muted">
                  {a?.outcome ?? states[r.status]}
                  {r.failure ? " · " + r.failure : ""}
                  {r.feedback ? " · Reviewed" : ""}
                </span>
              </summary>
              <div className="mt-3 space-y-3 border-l border-rule pl-4">
                <p className="whitespace-pre-wrap">{source.body ?? "Description unavailable"}</p>
                {a && (
                  <>
                    <p className="font-medium">{a.next}</p>
                    <p>
                      Intent · {a.intent} · {a.coverage} source coverage
                    </p>
                    <ul>
                      {a.criteria.map((c) => (
                        <li key={c.criterion} className="py-1">
                          <span className="capitalize">{c.criterion}</span> · {c.state}{" "}
                          <span className="text-ink-muted">{c.references.join(", ")}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-ink-muted">
                      {r.relationships.length
                        ? r.relationships
                            .map(
                              (p) =>
                                "#" +
                                p.other +
                                " · " +
                                (p.outcome === "duplicate" ? "potential duplicate" : p.outcome) +
                                (p.feedback ? " (" + p.feedback + ")" : "")
                            )
                            .join(", ")
                        : data.semanticCoverage
                          ? "No current match in available comparisons."
                          : "Relationship evidence unavailable."}
                    </p>
                    <details className="text-ink-muted">
                      <summary className="cursor-pointer">
                        Assessment details · revision {source.revision}
                      </summary>
                      <p className="my-2">
                        {new Date(r.completed).toLocaleString()} · {a.version} · {a.decision.model} ·{" "}
                        {a.decision.version}
                      </p>
                      {a.decision.answers.map((q) => (
                        <p key={q.criteria}>
                          {q.criteria} {q.answer ?? "Abstained"}
                        </p>
                      ))}
                      <p>
                        Body references use line numbers. No diff, CI or external links checked.
                        Synthetic samples have no GitHub destination.
                      </p>
                    </details>
                    <p role="status">
                      Workspace feedback
                      {r.feedback
                        ? " · " + r.feedback + " · " + new Date(r.reviewedAt!).toLocaleString()
                        : ""}
                    </p>
                    {data.canReview && (
                      <div className="flex flex-wrap gap-2">
                        {["Accept", "Disagree", "Dismiss"].map((label) => (
                          <Button
                            key={label}
                            disabled={!!progress}
                            onClick={() =>
                              update({ gate: "review", id: r.id, feedback: label.toLowerCase() })
                            }
                          >
                            {label}
                          </Button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </details>
          ))}
        </>
      )}
    </section>
  );
}
