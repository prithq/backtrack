"use client";

import { useEffect, useRef, useState } from "react";

import { ActionMenu } from "@/components/actions/action-menu";
import { Icon } from "@/components/icons";
import { Tag } from "@/components/ui/tag";
import { InboxIntelligence } from "./inbox-intelligence";
import type { ActionCapabilities, InboxItem } from "@/lib/api/types";
import { formatDateTime, formatShortDate, formatRelativeTime } from "@/lib/dates";
import { severityLabel } from "@/lib/inbox";
import { route } from "@/lib/navigation";

const reasonTitles: Record<string, string> = {
  security_label: "Security label without a decision",
  unassigned: "No owner",
  waiting_review: "Waiting for review",
  stale_activity: "No recent activity",
  stale_draft: "Draft left open"
};

export function InboxDetail({
  item,
  organizationId,
  workspaceSlug,
  capabilities,
  busy,
  onClose,
  onDefer,
  onDismiss,
  onRestore
}: {
  item: InboxItem;
  organizationId: string;
  workspaceSlug: string;
  capabilities: ActionCapabilities | undefined;
  busy: boolean;
  onClose: () => void;
  onDefer: (until: "later_today" | "tomorrow" | "next_week") => void;
  onDismiss: (reason: string) => void;
  onRestore: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [dismissReason, setDismissReason] = useState("");
  const unavailable =
    item.repository.availability !== "AVAILABLE" ||
    !item.repository.isActive ||
    item.repository.isArchived ||
    item.repository.installationStatus !== "ACTIVE";

  // This is a non-modal drawer, not a native dialog: the nested action
  // confirmation is a native modal dialog, and nesting two modal dialogs makes
  // Escape close both. Focus is still moved in, restored on close, and trapped
  // within the panel while the action dialog is not open.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (document.querySelector("dialog[open]")) return;

    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key !== "Tab") return;

    const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    if (!focusable || focusable.length === 0) return;

    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-40">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-ink/25"
      />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={`inbox-detail-${item.id}`}
        onKeyDown={onKeyDown}
        className="absolute inset-y-0 right-0 flex w-full max-w-[540px] flex-col border-l border-rule bg-paper text-ink shadow-overlay"
      >
        <header className="flex shrink-0 items-start gap-4 border-b border-rule px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-2xs text-ink-muted">
              {item.kind === "pull" ? "Pull request" : "Issue"} #{item.number}
            </p>
            <h2
              id={`inbox-detail-${item.id}`}
              className="mt-1 text-[15px] font-semibold leading-6 text-ink"
            >
              {item.title}
            </h2>
            <a
              href={item.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-1.5 inline-flex items-center gap-1 rounded-xs text-2xs text-ink-muted transition-colors hover:text-ink"
            >
              <span className="font-mono">{item.repository.fullName}</span>
              <Icon name="arrowUpRight" size={12} />
              <span className="sr-only">Open on GitHub</span>
            </a>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close detail panel"
            className="grid size-8 shrink-0 place-items-center rounded-sm text-ink-muted transition-colors hover:bg-paper-sunk hover:text-ink"
          >
            <Icon name="close" size={17} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
          {unavailable ? (
            <p className="rounded-sm border-l-2 border-amber bg-amber-soft/40 px-3 py-2 text-xs leading-5 text-ink-soft">
              This repository is paused or unavailable. History is kept, but GitHub
              actions are not available until it is restored.
            </p>
          ) : null}

          <section aria-labelledby="inbox-why">
            <h3 id="inbox-why" className="text-2xs font-semibold text-ink-muted">
              Why this is here
            </h3>
            <ul className="mt-3 space-y-4">
              {item.reasons.map((reason) => (
                <li key={reason.code} className="border-l border-rule-strong pl-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-xs font-medium text-ink">
                      {reasonTitles[reason.code] ?? reason.code}
                    </p>
                    <p className="text-2xs text-ink-muted">
                      <span className={reason.severity === "now" ? "font-medium text-amber" : ""}>
                        {severityLabel(reason.severity)}
                      </span>{" "}
                      · {reason.thresholdDays}-day threshold
                    </p>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-ink-soft">{reason.message}</p>
                  <p className="mt-1 text-2xs text-ink-muted">
                    Observed for {reason.observedDays}{" "}
                    {reason.observedDays === 1 ? "day" : "days"}.
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="inbox-next" className="mt-6">
            <h3 id="inbox-next" className="text-2xs font-semibold text-ink-muted">
              Suggested next step
            </h3>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-rule bg-paper-sunk/50 px-3 py-2.5">
              <p className="max-w-[34ch] text-xs leading-5 text-ink-soft">
                {item.suggestedAction.label}. Backtrack does not post a comment or
                change GitHub until you confirm an action.
              </p>
              {item.suggestedAction.href ? (
                <a
                  href={item.suggestedAction.href}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-7 items-center gap-1 rounded-sm border border-rule bg-paper px-2 text-2xs font-medium text-ink-soft transition-colors hover:border-rule-strong hover:text-ink"
                >
                  View on GitHub
                  <Icon name="arrowUpRight" size={12} />
                </a>
              ) : null}
            </div>
          </section>

          <InboxIntelligence
            organizationId={organizationId}
            issueId={item.id}
            onDefer={() => onDefer("next_week")}
          />

          <section aria-labelledby="inbox-context" className="mt-6">
            <h3 id="inbox-context" className="text-2xs font-semibold text-ink-muted">
              Context
            </h3>
            <dl className="mt-2 divide-y divide-rule-soft border-y border-rule-soft text-xs">
              {[
                {
                  label: "Repository",
                  value: (
                    <a
                      href={
                        item.kind === "pull"
                          ? route.repoPulls(workspaceSlug, item.repository.name)
                          : route.repoIssues(workspaceSlug, item.repository.name)
                      }
                      className="text-ink-soft hover:text-blue"
                    >
                      {item.repository.fullName}
                    </a>
                  )
                },
                {
                  label: "State",
                  value: <span className="capitalize">{item.state}</span>
                },
                {
                  label: "Assignee",
                  value: item.assignees.length > 0 ? item.assignees.join(", ") : "None"
                },
                {
                  label: "Labels",
                  value: item.labels.length > 0 ? item.labels.join(", ") : "None"
                },
                {
                  label: "Last update",
                  value: formatDateTime(item.remoteUpdatedAt)
                }
              ].map((row) => (
                <div key={row.label} className="flex items-baseline justify-between gap-4 py-2">
                  <dt className="text-ink-muted">{row.label}</dt>
                  <dd className="max-w-[62%] text-right text-ink-soft">{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="inbox-actions" className="mt-6">
            <h3 id="inbox-actions" className="text-2xs font-semibold text-ink-muted">
              Actions
            </h3>
            <div className="mt-2">
              {capabilities && !unavailable ? (
                <ActionMenu
                  organizationId={organizationId}
                  repository={{
                    id: item.repository.id,
                    name: item.repository.name,
                    fullName: item.repository.fullName
                  }}
                  targetType={item.kind === "pull" ? "pull_request" : "issue"}
                  number={item.number}
                  title={item.title}
                  state={item.state}
                  updatedAt={item.remoteUpdatedAt}
                  capabilities={capabilities}
                />
              ) : (
                <p className="text-xs leading-5 text-ink-muted">
                  GitHub actions are unavailable for this repository. You can still
                  inspect the conversation on GitHub.
                </p>
              )}
            </div>
          </section>

          <section aria-labelledby="inbox-personal" className="mt-6">
            <h3 id="inbox-personal" className="text-2xs font-semibold text-ink-muted">
              This inbox
            </h3>

            {item.workflow.state === "active" ? (
              <div className="mt-2 space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs text-ink-soft">Defer</span>
                  {[
                    { until: "later_today", label: "Later today" },
                    { until: "tomorrow", label: "Tomorrow" },
                    { until: "next_week", label: "One week" }
                  ].map((option) => (
                    <button
                      key={option.until}
                      type="button"
                      disabled={busy}
                      onClick={() => onDefer(option.until as "later_today" | "tomorrow" | "next_week")}
                      className="inline-flex h-7 items-center rounded-sm border border-rule bg-paper px-2 text-2xs text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
                    >
                      {option.label}
                    </button>
                  ))}
                </div>

                <div className="rounded-sm border border-rule p-3">
                  <label
                    htmlFor={`dismiss-reason-${item.id}`}
                    className="text-2xs text-ink-muted"
                  >
                    Dismiss with a note (optional)
                  </label>
                  <input
                    id={`dismiss-reason-${item.id}`}
                    value={dismissReason}
                    onChange={(event) => setDismissReason(event.target.value)}
                    maxLength={300}
                    placeholder="Handled elsewhere, not actionable…"
                    className="field mt-1.5"
                  />
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <p className="text-2xs leading-4 text-ink-muted">
                      Dismissing never closes or edits the GitHub issue.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onDismiss(dismissReason.trim())}
                      className="inline-flex h-7 shrink-0 items-center rounded-sm border border-rule bg-paper px-2.5 text-2xs font-medium text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-sm border border-rule bg-paper-sunk/50 px-3 py-2.5">
                <p className="text-xs leading-5 text-ink-soft">
                  {item.workflow.state === "deferred" && item.workflow.deferUntil
                    ? `Returns ${formatShortDate(item.workflow.deferUntil)}.`
                    : "Dismissed until the reading materially changes."}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRestore}
                  className="inline-flex h-7 items-center rounded-sm border border-rule bg-paper px-2.5 text-2xs font-medium text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk disabled:opacity-50"
                >
                  Restore
                </button>
              </div>
            )}
          </section>

          <details className="mt-6 border-t border-rule pt-3">
            <summary className="text-2xs font-medium text-ink-muted">Advanced</summary>
            <dl className="mt-2 space-y-1.5 text-2xs text-ink-muted">
              <div className="flex justify-between gap-4">
                <dt>Conversation id</dt>
                <dd className="font-mono text-ink-soft">{item.id}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>Remote update</dt>
                <dd>{formatRelativeTime(item.remoteUpdatedAt)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>Personal decision</dt>
                <dd>
                  {item.workflow.updatedAt
                    ? `${item.workflow.state} · ${formatRelativeTime(item.workflow.updatedAt)}`
                    : "None"}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt>Priority</dt>
                <dd>
                  <Tag tone={item.severity === "now" ? "amber" : "neutral"}>
                    {severityLabel(item.severity)}
                  </Tag>
                </dd>
              </div>
            </dl>
          </details>
        </div>
      </aside>
    </div>
  );
}
