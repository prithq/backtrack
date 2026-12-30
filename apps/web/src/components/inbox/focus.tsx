"use client";

import type { CareFinding, FocusSessionView, FocusView } from "@backtrack/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api/client";
import { workspacePath } from "@/lib/api/paths";
import { route } from "@/lib/navigation";

type Props = {
  workspace: string;
  slug: string;
  repository?: string;
  refresh?: number;
  inspect?: (id: string) => void;
  loaded?: string[];
};
type Action = "start" | "review" | "defer" | "skip" | "advance" | "finish" | "abandon";

function elapsed(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function Timer({ session }: { session: FocusSessionView }) {
  const [seconds, setSeconds] = useState(session.elapsed);
  useEffect(() => {
    const initial = Date.now();
    const timer = setInterval(
      () => setSeconds(session.elapsed + Math.floor((Date.now() - initial) / 1000)),
      1000
    );
    return () => clearInterval(timer);
  }, [session.elapsed]);
  return (
    <span className="tabular-nums">
      {elapsed(seconds)} elapsed ·{" "}
      {seconds >= session.targetMinutes * 60
        ? "Target reached. Continue or finish."
        : session.targetMinutes + " min target"}
    </span>
  );
}

function Evidence({ item }: { item: CareFinding }) {
  return (
    <div className="space-y-1 py-2 text-sm text-ink-muted">
      <p>
        {item.observation} · Open {item.ageDays} days
      </p>
      <p>
        Opened {new Date(item.openedAt).toLocaleDateString()} · Last update{" "}
        {new Date(item.updatedAt).toLocaleString()}
      </p>
      <p>
        {item.syncAt
          ? "Last full sync " + new Date(item.syncAt).toLocaleString()
          : "Full sync unconfirmed."}
      </p>
      {item.kind === "pull" && (
        <p>
          {item.reviewSyncAt
            ? "Review sync " + new Date(item.reviewSyncAt).toLocaleString()
            : "Review coverage incomplete."}{" "}
          Request age and maintainer identity are unknown.
        </p>
      )}
    </div>
  );
}

export function FocusSummary({ session: s }: { session: FocusSessionView }) {
  return (
    <div className="space-y-1 text-sm">
      <p className="text-base font-semibold">
        {s.status === "completed"
          ? "Session complete"
          : s.status === "abandoned"
            ? "Session abandoned"
            : "Finished early"}{" "}
        · {elapsed(s.elapsed)}
      </p>
      <p>
        {s.done.reviewed} reviewed · {s.done.skipped} skipped · {s.done.deferred} deferred ·{" "}
        {s.done.unavailable} changed or unavailable · {s.remaining} remaining
      </p>
      <p>{s.successes} of your actions confirmed successful on these items during the session.</p>
    </div>
  );
}

export function Focus({ workspace, slug, repository, refresh, inspect, loaded }: Props) {
  const router = useRouter();
  const [data, setData] = useState<FocusView>();
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(true);
  const active = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const path = workspacePath(workspace) + "/inbox/focus";
  const url = path + (repository ? "?repositoryId=" + encodeURIComponent(repository) : "");
  const s = data?.session;
  const current = s?.current;
  const fact = current?.evidence;
  const focusHeading = () => requestAnimationFrame(() => heading.current?.focus());
  useEffect(() => {
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    apiFetch<FocusView>(url, { signal: controller.signal, cache: "no-store" })
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => active.current?.abort();
  }, [url, refresh]);
  async function request(action?: Action, open = expanded) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const body =
        action === "start"
          ? { action, repositoryId: repository, previous: data?.previous ?? null }
          : { action, repositoryId: repository, sessionId: s?.id, position: current?.position };
      const result = await apiFetch<FocusView>(action ? path : url, {
        signal: controller.signal,
        cache: "no-store",
        ...(action ? { method: "POST", body } : {})
      });
      if (controller.signal.aborted) return;
      setError(false);
      setData(result);
      setExpanded(open);
      if (action === "defer") router.refresh();
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        focusHeading();
      }
    }
  }
  const close = () => {
    setExpanded(false);
    focusHeading();
  };
  const controlsDisabled = busy || error;
  const button = (action: Action, label: string, primary = false) => (
    <Button
      size="lg"
      variant={primary ? "primary" : "secondary"}
      disabled={controlsDisabled}
      onClick={() => request(action, true)}
    >
      {label}
    </Button>
  );
  const scope = s?.repositoryId ? "Project session" : "Workspace session";
  return (
    <section
      aria-label="Focused maintenance"
      className="my-5 min-w-0 border-y border-rule py-5 text-sm leading-6 [overflow-wrap:anywhere]"
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 tabIndex={-1} ref={heading} className="text-lg font-semibold tracking-tight">
            {expanded && s ? scope : "10-minute maintenance session"}
          </h2>
          {!expanded && data && (
            <p className="text-ink-muted">
              {current
                ? scope + " · " + s!.remaining + " remaining"
                : !data.projects
                  ? "No accessible projects."
                  : data.selected
                    ? data.selected +
                      " suggested across " +
                      data.selectedProjects +
                      (data.selectedProjects === 1 ? " project" : " projects") +
                      (repository ? "" : " · Workspace-wide")
                    : data.hidden
                      ? "All observed work is deferred or dismissed."
                      : "No actionable items in this reading."}
            </p>
          )}
        </div>
        {!expanded &&
          data &&
          !error &&
          (current ? (
            <Button size="lg" variant="primary" disabled={busy} onClick={() => request(undefined, true)}>
              Resume session
            </Button>
          ) : (
            data.selected > 0 && button("start", "Start session", true)
          ))}
        {expanded && s && (
          <Button disabled={busy} variant="ghost" onClick={close}>
            {repository ? "Back to project" : "Back to Inbox"}
          </Button>
        )}
      </div>
      {busy && <p role="status">Checking session…</p>}
      {error && (
        <div role="alert" className="mt-3">
          Couldn’t verify progress. Refresh before continuing.{" "}
          <Button disabled={busy} onClick={() => request()}>
            Retry check
          </Button>
        </div>
      )}
      {data && !error && (
        <>
          {!expanded && (
            <details className="mt-3">
              <summary className="cursor-pointer font-medium">
                Contributor care · {data.outstanding} observed · {data.requested} PRs with review
                requests{data.partial ? " · Partial coverage" : ""}
              </summary>
              <div className="mt-2 space-y-2 text-ink-soft">
                <p>
                  {data.projects} eligible projects · {data.unassigned} unassigned findings ·{" "}
                  {data.hidden} deferred or dismissed
                </p>
                <p>
                  Time open · Under 14 days {data.bands[0]} · 14–29 days {data.bands[1]} · 30+ days{" "}
                  {data.bands[2]}
                </p>
                <p>
                  Age starts at opening. Time waiting for a response is unknown.{" "}
                  {data.truncated ? "Scan limit reached. " : ""}Counts cover synchronized evidence only.
                </p>
                {data.oldest && (
                  <div>
                    <p className="font-medium">
                      Oldest · {data.oldest.repository.fullName} #{data.oldest.number} ·{" "}
                      {data.oldest.title}
                    </p>
                    <Evidence item={data.oldest} />
                    <p>{data.oldest.next}</p>
                  </div>
                )}
                {data.oldestReview && data.oldestReview.id !== data.oldest?.id && (
                  <div>
                    <p className="font-medium">
                      Oldest PR with a request · {data.oldestReview.repository.fullName} #
                      {data.oldestReview.number} · {data.oldestReview.title}
                    </p>
                    <Evidence item={data.oldestReview} />
                    <p>{data.oldestReview.next}</p>
                  </div>
                )}
                <Button disabled={busy} onClick={() => request()}>
                  Refresh plan
                </Button>
              </div>
            </details>
          )}
          {!expanded && s && !current && (
            <details className="mt-2">
              <summary className="cursor-pointer">Last session</summary>
              <FocusSummary session={s} />
            </details>
          )}
          {expanded && s && !current && (
            <div className="mt-4">
              <FocusSummary session={s} />
            </div>
          )}
          {expanded && s && current && (
            <div className="mt-4 max-w-[72ch] space-y-4">
              <div className="flex flex-wrap justify-between gap-2 text-ink-muted">
                <span>
                  Item {current.position} of {s.total} · {s.total - s.remaining} processed
                </span>
                <Timer key={data.checkedAt} session={s} />
              </div>
              <progress
                aria-label="Items processed"
                className="block h-1 w-full accent-ink"
                max={s.total}
                value={s.total - s.remaining}
              />
              {fact ? (
                <>
                  <div>
                    <p className="text-ink-muted">
                      {fact.repository.fullName} · {fact.kind === "pull" ? "PR" : "Issue"} #{fact.number}{" "}
                      · {fact.severity}
                    </p>
                    <h3 className="mt-1 text-xl font-semibold leading-tight">{fact.title}</h3>
                  </div>
                  <p className="text-base">
                    {fact.observation} · Open {fact.ageDays} days
                  </p>
                  <p className="text-base">{fact.next}</p>
                  {current.action && (
                    <p>
                      Latest recorded action · {current.action}.{" "}
                      <Link href={route.actions(slug)} className="underline">
                        Check Activity
                      </Link>
                    </p>
                  )}
                  <details>
                    <summary className="cursor-pointer font-medium">Supporting evidence</summary>
                    <Evidence item={fact} />
                    <p>
                      Checked {new Date(data.checkedAt).toLocaleString()}. Synthetic assessments,
                      relationships and drafts are separate from synchronized work.
                    </p>
                    <Link
                      href={route.insights(slug) + "?project=" + encodeURIComponent(fact.repository.id)}
                      className="underline"
                    >
                      Contribution insights
                    </Link>
                    {inspect &&
                      fact.repository.fullName !== "fixture-org/fixture-repo" &&
                      loaded?.includes(fact.id) && (
                        <Button className="ml-2" onClick={() => inspect(fact.id)}>
                          Inspect queue item
                        </Button>
                      )}
                  </details>
                  <div className="flex flex-wrap gap-2">
                    {button("review", "Mark reviewed", true)}
                    {button("skip", "Skip")}
                    {button("defer", "Defer 24 hours")}
                  </div>
                  <p className="text-ink-muted">
                    Review and skip apply only here. Deferring also moves the item out of your active
                    queue. Nothing is posted.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    {current.state === "changed"
                      ? "Evidence changed. Review the updated item in your queue."
                      : "This item is no longer available in the current plan."}
                  </p>
                  {button("advance", "Continue", true)}
                </>
              )}
              <div className="flex flex-wrap gap-2 border-t border-rule pt-3">
                <Button disabled={busy} onClick={() => request()}>
                  Refresh evidence
                </Button>
                {button("finish", "Finish early")}
                <details>
                  <summary className="cursor-pointer p-2">End without completing</summary>
                  <p>This ends the plan and keeps recorded decisions.</p>
                  {button("abandon", "Abandon session")}
                </details>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
