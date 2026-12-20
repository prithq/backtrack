"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/ui/tag";
import type {
  ActionCapabilities,
  ActionCapability,
  ActionCode,
  ActionRecord,
  ActionRequest,
  ActionTargetType
} from "@/lib/api/types";
import { ApiError, api } from "@/lib/api/client";
import {
  actionIsTerminal,
  subscribeActions,
  trackAction
} from "@/lib/action-tracker";
import { formatRelativeTime } from "@/lib/dates";
import { newIdempotencyKey } from "@/lib/idempotency";

type TargetState = "open" | "closed" | "merged";

const issueActions: ActionCode[] = [
  "issue.close",
  "issue.reopen",
  "issue.assign",
  "issue.unassign",
  "issue.add_label",
  "issue.remove_label"
];

const pullActions: ActionCode[] = ["pull.close", "pull.reopen"];

const needsLogin = (action: ActionCode) =>
  action === "issue.assign" || action === "issue.unassign";

const needsLabel = (action: ActionCode) =>
  action === "issue.add_label" || action === "issue.remove_label";

const actionDisabledReason = (
  capability: ActionCapability,
  state: TargetState
): string | null => {
  if (!capability.available) return capability.reason;
  if (capability.action.endsWith(".close") && state !== "open") {
    return "The conversation is not open.";
  }
  if (capability.action.endsWith(".reopen") && state !== "closed") {
    return state === "merged"
      ? "A merged pull request cannot be reopened."
      : "The conversation is not closed.";
  }
  return null;
};

const expectedText = (
  action: ActionCode,
  login: string,
  label: string
): string => {
  switch (action) {
    case "issue.close":
      return "Close the issue on GitHub.";
    case "issue.reopen":
      return "Reopen the issue on GitHub.";
    case "pull.close":
      return "Close the pull request without merging it.";
    case "pull.reopen":
      return "Reopen the closed pull request.";
    case "issue.assign":
      return `Assign @${login || "…"} to the issue.`;
    case "issue.unassign":
      return `Remove @${login || "…"} from the assignees.`;
    case "issue.add_label":
      return `Add the label “${label || "…"}” to the issue.`;
    case "issue.remove_label":
      return `Remove the label “${label || "…"}” from the issue.`;
  }
};

const statusTone = {
  pending: "amber",
  running: "amber",
  succeeded: "green",
  failed: "rust"
} as const;

export function ActionMenu({
  organizationId,
  repository,
  targetType,
  number,
  title,
  state,
  updatedAt,
  capabilities
}: {
  organizationId: string;
  repository: { id: string; name: string; fullName: string };
  targetType: ActionTargetType;
  number: number;
  title: string;
  state: TargetState;
  updatedAt: string;
  capabilities: ActionCapabilities;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<ActionCode | null>(null);
  const [login, setLogin] = useState("");
  const [label, setLabel] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<ActionRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ActionRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [watcherId, setWatcherId] = useState<string | null>(null);
  const resultRef = useRef<ActionRecord | null>(null);

  useEffect(() => {
    resultRef.current = result;
  }, [result]);

  const relevant = capabilities.actions.filter((entry) =>
    (targetType === "issue" ? issueActions : pullActions).includes(entry.action)
  );

  const open = () => {
    setSelected(null);
    setResult(null);
    setError(null);
    dialogRef.current?.showModal();
    void loadHistory();
  };

  const close = () => dialogRef.current?.close();

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const page = await api.listActions(organizationId, repository.id, {
        number,
        limit: 5
      });
      setHistory(page.items);
    } catch {
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [organizationId, repository.id, number]);

  useEffect(() => {
    if (!watcherId) return;

    return subscribeActions(watcherId, (entries) => {
      const current = resultRef.current;
      if (!current) return;
      const tracked = entries.find((entry) => entry.actionId === current.id);
      if (!tracked) return;

      setResult((previous) =>
        previous
          ? {
              ...previous,
              status: tracked.status,
              error: tracked.error
                ? { code: "CLIENT_SYNC", message: tracked.error }
                : previous.error
            }
          : previous
      );

      if (actionIsTerminal(tracked.status)) {
        void loadHistory();
      }
    });
  }, [watcherId, loadHistory]);



  async function submit() {
    if (!selected) return;
    setPending(true);
    setError(null);
    setResult(null);

    const request: ActionRequest = {
      action: selected,
      targetType,
      number,
      expectedState: state,
      expectedUpdatedAt: updatedAt,
      ...(needsLogin(selected) ? { login } : {}),
      ...(needsLabel(selected) ? { label } : {})
    };

    try {
      const created = await api.createAction(
        organizationId,
        repository.id,
        newIdempotencyKey(),
        request
      );
      setResult(created);
      setWatcherId(created.actor.id);
      trackAction(created.actor.id, organizationId, created);
      await loadHistory();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "The action could not be queued."
      );
    } finally {
      setPending(false);
    }
  }

  async function undo(action: ActionRecord) {
    setPending(true);
    setError(null);
    setResult(null);

    try {
      const created = await api.undoAction(
        organizationId,
        repository.id,
        action.id,
        newIdempotencyKey()
      );
      setResult(created);
      setWatcherId(created.actor.id);
      trackAction(created.actor.id, organizationId, created);
      await loadHistory();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "The action could not be undone."
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="inline-flex h-7 items-center gap-1 rounded-sm border border-rule bg-paper px-2 text-2xs text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk"
      >
        <Icon name="more" size={13} />
        Triage
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={`action-dialog-title-${targetType}-${number}`}
        className="m-auto w-[min(92vw,560px)] rounded-md border border-rule bg-paper p-0 text-ink backdrop:bg-ink/30"
      >
        <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
          <div className="min-w-0">
            <h2
              id={`action-dialog-title-${targetType}-${number}`}
              className="text-sm font-semibold text-ink"
            >
              Triage #{number}
            </h2>
            <p className="mt-0.5 max-w-[48ch] truncate text-2xs text-ink-muted">
              {title}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="grid size-8 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunk hover:text-ink"
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
          <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-y-2 text-xs">
            <dt className="text-ink-muted">Repository</dt>
            <dd className="font-mono text-ink-soft">{repository.fullName}</dd>
            <dt className="text-ink-muted">Target</dt>
            <dd className="text-ink">
              {targetType === "issue" ? "Issue" : "Pull request"} #{number}
            </dd>
            <dt className="text-ink-muted">Current state</dt>
            <dd className="capitalize text-ink">{state}</dd>
          </dl>

          {!result ? (
            <>
              <p className="mt-4 text-2xs font-medium text-ink-muted">Available actions</p>
              <div className="mt-2 space-y-1.5">
                {relevant.map((capability) => {
                  const reason = actionDisabledReason(capability, state);
                  const active = selected === capability.action;
                  return (
                    <button
                      key={capability.action}
                      type="button"
                      disabled={reason !== null || pending}
                      onClick={() => {
                        setSelected(capability.action);
                        setError(null);
                      }}
                      className={`flex w-full items-start justify-between gap-3 rounded-sm border px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? "border-blue bg-blue-soft"
                          : "border-rule bg-paper hover:bg-paper-sunk"
                      } disabled:cursor-not-allowed disabled:opacity-55`}
                    >
                      <span>
                        <span className="block font-medium text-ink">
                          {capability.label}
                        </span>
                        <span className="mt-0.5 block text-2xs text-ink-muted">
                          {reason ?? (capability.reversible ? "Reversible" : "No safe undo")}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {selected && needsLogin(selected) ? (
                <label className="mt-4 flex flex-col gap-1 text-2xs text-ink-muted">
                  GitHub login
                  <input
                    value={login}
                    onChange={(event) => setLogin(event.target.value)}
                    placeholder="octocat"
                    className="field"
                  />
                </label>
              ) : null}

              {selected && needsLabel(selected) ? (
                <label className="mt-4 flex flex-col gap-1 text-2xs text-ink-muted">
                  Label name
                  <input
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                    placeholder="docs"
                    className="field"
                  />
                </label>
              ) : null}

              {selected ? (
                <div className="mt-4 rounded-sm border border-rule bg-paper-sunk px-3 py-2.5">
                  <p className="text-2xs font-medium text-ink">Expected result</p>
                  <p className="mt-1 text-xs leading-5 text-ink-soft">
                    {expectedText(selected, login, label)}
                  </p>
                  <p className="mt-2 text-2xs leading-relaxed text-ink-muted">
                    This writes to GitHub. Backtrack records who requested it; the
                    local view updates after GitHub confirms the change.
                  </p>
                </div>
              ) : null}

              {error ? (
                <p role="alert" className="mt-3 rounded-sm border-l-2 border-rust bg-rust-soft px-3 py-2 text-xs text-rust">
                  {error}
                </p>
              ) : null}

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-rule pt-3">
                <Button variant="secondary" onClick={close} disabled={pending}>
                  Cancel
                </Button>
                <Button
                  variant="accent"
                  onClick={submit}
                  disabled={
                    !selected ||
                    pending ||
                    (needsLogin(selected) && !login.trim()) ||
                    (needsLabel(selected) && !label.trim())
                  }
                >
                  {pending ? "Working…" : "Confirm action"}
                </Button>
              </div>
            </>
          ) : (
            <div className="mt-4">
              <div className="rounded-sm border border-rule px-3 py-3">
                <p className="flex items-center gap-2 text-xs font-medium text-ink">
                  <Tag tone={statusTone[result.status]}>{result.status}</Tag>
                  {result.label}
                </p>
                {result.status === "succeeded" ? (
                  <p className="mt-2 text-xs leading-5 text-ink-soft">
                    GitHub accepted the action
                    {result.result?.noop ? " (already in that state)" : ""}. The local
                    record will refresh with the next synchronization.
                  </p>
                ) : result.status === "failed" ? (
                  <p className="mt-2 text-xs leading-5 text-rust">
                    {result.error?.message ?? "The action failed."}
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-ink-soft">
                    The request is queued. This dialog will show the result.
                  </p>
                )}
              </div>
              <div className="mt-4 flex items-center justify-end gap-2">
                {result.status === "succeeded" && result.undoAvailable ? (
                  <Button
                    variant="secondary"
                    onClick={() => undo(result)}
                    disabled={pending}
                  >
                    Undo {result.label.toLowerCase()}
                  </Button>
                ) : null}
                <Button variant="accent" onClick={() => setResult(null)}>
                  Done
                </Button>
              </div>
            </div>
          )}

          <div className="mt-6 border-t border-rule pt-3">
            <p className="text-2xs font-medium text-ink-muted">Recent actions</p>
            {historyLoading ? (
              <p className="mt-2 text-2xs text-ink-muted">Loading…</p>
            ) : history.length === 0 ? (
              <p className="mt-2 text-2xs text-ink-muted">
                No actions recorded for this conversation.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-rule">
                {history.map((entry) => (
                  <li key={entry.id} className="flex items-start justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-2xs">
                        <Tag tone={statusTone[entry.status]}>{entry.status}</Tag>
                        <span className="font-medium text-ink">{entry.label}</span>
                      </p>
                      <p className="mt-0.5 text-2xs text-ink-muted">
                        {entry.actor.name ?? "A member"} ·{" "}
                        {formatRelativeTime(entry.createdAt)}
                        {entry.undoOfActionId ? " · reversal" : ""}
                      </p>
                    </div>
                    {entry.undoAvailable ? (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => undo(entry)}
                        className="shrink-0 text-2xs font-medium text-blue hover:underline disabled:opacity-50"
                      >
                        Undo
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="mt-4 text-2xs leading-relaxed text-ink-muted">
            Review actions (approve / request changes) are intentionally not
            available: they require broader GitHub permissions and create review
            events that cannot be reliably undone.
          </p>
        </div>
      </dialog>
    </>
  );
}
