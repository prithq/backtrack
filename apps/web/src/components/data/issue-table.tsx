"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { ActionMenu } from "@/components/actions/action-menu";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/ui/tag";
import { ApiError, api } from "@/lib/api/client";
import type {
  ActionCapabilities,
  BulkActionCode,
  BulkActionRequest,
  BulkPreview,
  BulkResult,
  IssueListItem,
  Repository
} from "@/lib/api/types";
import { trackActions } from "@/lib/action-tracker";
import { formatRelativeTime } from "@/lib/dates";
import { newIdempotencyKey } from "@/lib/idempotency";
import { route } from "@/lib/navigation";

export interface RowActionContext {
  organizationId: string;
  repository: { id: string; name: string; fullName: string };
  capabilities: ActionCapabilities;
}

const BULK_ACTIONS: { value: BulkActionCode; label: string }[] = [
  { value: "issue.close", label: "Close issues" },
  { value: "issue.reopen", label: "Reopen issues" },
  { value: "issue.assign", label: "Assign issues" },
  { value: "issue.unassign", label: "Unassign issues" },
  { value: "issue.add_label", label: "Add label" },
  { value: "issue.remove_label", label: "Remove label" }
];

const needsLogin = (action: BulkActionCode) =>
  action === "issue.assign" || action === "issue.unassign";
const needsLabel = (action: BulkActionCode) =>
  action === "issue.add_label" || action === "issue.remove_label";

function StateTag({ state }: { state: "OPEN" | "CLOSED" }) {
  return <Tag tone={state === "OPEN" ? "blue" : "neutral"}>{state === "OPEN" ? "Open" : "Closed"}</Tag>;
}

export function IssueTable({
  items,
  workspaceSlug,
  showRepository = false,
  actionContext
}: {
  items: (IssueListItem & { repository?: Repository })[];
  workspaceSlug: string;
  showRepository?: boolean;
  actionContext?: RowActionContext;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkAction, setBulkAction] = useState<BulkActionCode>("issue.close");
  const [login, setLogin] = useState("");
  const [label, setLabel] = useState("");
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectable = useMemo(
    () => (actionContext ? items.map((issue) => issue.number) : []),
    [actionContext, items]
  );
  const allSelected =
    selectable.length > 0 && selectable.every((number) => selected.has(number));
  const selectedCount = selectable.filter((number) => selected.has(number)).length;

  const toggle = (number: number) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(number)) next.delete(number);
      else next.add(number);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(selectable));
  };

  const closeDialog = () => {
    dialogRef.current?.close();
    if (result) setSelected(new Set());
    setPreview(null);
    setResult(null);
    setError(null);
  };

  const buildRequest = (numbers: Set<number> = selected): BulkActionRequest | null => {
    if (!actionContext) return null;
    const targets = items
      .filter((issue) => numbers.has(issue.number))
      .map((issue) => ({
        number: issue.number,
        expectedState: issue.state === "OPEN" ? ("open" as const) : ("closed" as const),
        expectedUpdatedAt: issue.remoteUpdatedAt
      }));

    if (targets.length === 0) return null;

    return {
      action: bulkAction,
      targets,
      ...(needsLogin(bulkAction) ? { login } : {}),
      ...(needsLabel(bulkAction) ? { label } : {})
    };
  };

  async function openPreview(numbers: Set<number> = selected) {
    if (!actionContext) return;
    const request = buildRequest(numbers);
    if (!request) return;

    setPending(true);
    setError(null);
    setResult(null);
    setPreview(null);
    if (!dialogRef.current?.open) {
      dialogRef.current?.showModal();
    }

    try {
      setPreview(await api.previewBulk(actionContext.organizationId, actionContext.repository.id, request));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "The selection could not be reviewed.");
    } finally {
      setPending(false);
    }
  }

  async function confirmBulk() {
    if (!actionContext) return;
    const request = buildRequest();
    if (!request) return;

    setPending(true);
    setError(null);

    try {
      const response = await api.createBulk(
        actionContext.organizationId,
        actionContext.repository.id,
        newIdempotencyKey(),
        request
      );
      setResult(response);

      const actions = response.items
        .map((item) => item.action)
        .filter((action): action is NonNullable<typeof action> => action !== null);
      if (actions.length > 0) {
        trackActions(actions[0]!.actor.id, actionContext.organizationId, actions);
      }

      if (response.summary.queued + response.summary.replayed > 0) {
        router.refresh();
      }
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "The bulk action could not be queued.");
    } finally {
      setPending(false);
    }
  }

  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-rule bg-paper-sunk px-4 py-8 text-center">
        <p className="text-sm font-medium text-ink">No issues match this view</p>
        <p className="mt-1 text-xs text-ink-muted">
          The API returned an empty page. Change the filters, or synchronize the
          repository if it has never completed a run.
        </p>
      </div>
    );
  }

  return (
    <>
      {actionContext && selectedCount > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-sm border border-rule bg-paper-sunk px-3 py-2">
          <span className="text-2xs font-medium text-ink">
            {selectedCount} selected
          </span>
          <select
            value={bulkAction}
            onChange={(event) => setBulkAction(event.target.value as BulkActionCode)}
            className="field h-7 w-auto text-2xs"
            aria-label="Bulk action"
          >
            {BULK_ACTIONS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
          {needsLogin(bulkAction) ? (
            <input
              value={login}
              onChange={(event) => setLogin(event.target.value)}
              placeholder="GitHub login"
              aria-label="GitHub login"
              className="field h-7 w-36 text-2xs"
            />
          ) : null}
          {needsLabel(bulkAction) ? (
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Label name"
              aria-label="Label name"
              className="field h-7 w-32 text-2xs"
            />
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            disabled={
              selectedCount === 0 ||
              (needsLogin(bulkAction) && !login.trim()) ||
              (needsLabel(bulkAction) && !label.trim())
            }
            onClick={() => openPreview()}
          >
            Review {selectedCount || ""} selected
          </Button>
          <span className="ml-auto text-2xs text-ink-muted">
            Each issue is validated independently.
          </span>
        </div>
      ) : null}

      <div className="min-w-0 overflow-x-auto rounded-lg border border-rule">
        <table className="triage-table w-full min-w-[760px] border-collapse text-left text-xs">
          <caption className="sr-only">
            Issues with state, labels, assignee, and last update.
          </caption>
          <thead>
            <tr className="border-b border-rule text-2xs text-ink-muted">
              {actionContext ? (
                <th scope="col" className="w-8 py-2 pr-2 font-medium">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Select all issues on this page"
                  />
                </th>
              ) : null}
              <th scope="col" className="py-2 pr-3 font-medium">State</th>
              <th scope="col" className="py-2 pr-3 font-medium">Issue</th>
              <th scope="col" className="py-2 pr-3 font-medium">Labels</th>
              <th scope="col" className="py-2 pr-3 font-medium">Assignee</th>
              {showRepository ? (
                <th scope="col" className="py-2 pr-3 font-medium">Repository</th>
              ) : null}
              <th scope="col" className="py-2 text-right font-medium">Updated</th>
              {actionContext ? (
                <th scope="col" className="py-2 pl-3 text-right font-medium">
                  Actions
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {items.map((issue) => (
              <tr key={`${issue.repository?.id ?? "repo"}-${issue.id}`} className="border-b border-rule/70 align-top">
                {actionContext ? (
                  <td className="py-3 pr-2">
                    <input
                      type="checkbox"
                      checked={selected.has(issue.number)}
                      onChange={() => toggle(issue.number)}
                      aria-label={`Select issue #${issue.number}`}
                    />
                  </td>
                ) : null}
                <td className="py-3 pr-3">
                  <StateTag state={issue.state} />
                </td>
                <td className="py-3 pr-3">
                  <div className="flex min-w-0 flex-col">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-2xs text-ink-muted">#{issue.number}</span>
                      <a
                        href={issue.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium text-ink underline-offset-2 hover:text-blue hover:underline"
                      >
                        {issue.title}
                      </a>
                    </span>
                    <span className="mt-0.5 text-2xs text-ink-muted">
                      {issue.author ? `@${issue.author.login}` : "Unknown author"} ·{" "}
                      {issue.commentsCount} comments
                    </span>
                  </div>
                </td>
                <td className="py-3 pr-3">
                  <div className="flex max-w-[220px] flex-wrap gap-1">
                    {issue.labels.slice(0, 3).map((entry) => (
                      <span
                        key={entry.label.name}
                        className="inline-flex items-center gap-1 rounded-full border border-rule bg-paper-sunk px-1.5 py-0.5 text-xs text-ink-muted"
                      >
                        {entry.label.color ? (
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: `#${entry.label.color}` }}
                            aria-hidden="true"
                          />
                        ) : null}
                        {entry.label.name}
                      </span>
                    ))}
                    {issue.labels.length > 3 ? (
                      <span className="text-xs text-ink-muted">
                        +{issue.labels.length - 3}
                      </span>
                    ) : null}
                    {issue.labels.length === 0 ? (
                      <span className="text-2xs text-ink-faint">None</span>
                    ) : null}
                  </div>
                </td>
                <td className="py-3 pr-3 text-ink-soft">
                  {issue.assignees.length === 0 ? (
                    <span className="text-2xs font-medium text-amber">Unassigned</span>
                  ) : (
                    <span className="inline-flex flex-wrap gap-1">
                      {issue.assignees.slice(0, 2).map((entry) => (
                        <span key={entry.actor.login} className="text-2xs">
                          @{entry.actor.login}
                        </span>
                      ))}
                    </span>
                  )}
                </td>
                {showRepository ? (
                  <td className="py-3 pr-3">
                    {issue.repository ? (
                      <Link
                        href={route.repoIssues(workspaceSlug, issue.repository.name)}
                        className="font-mono text-2xs text-ink-muted hover:text-blue"
                      >
                        {issue.repository.fullName}
                      </Link>
                    ) : (
                      <span className="text-2xs text-ink-faint">—</span>
                    )}
                  </td>
                ) : null}
                <td className="py-3 text-right text-2xs text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <Icon name="clock" size={11} />
                    {formatRelativeTime(issue.remoteUpdatedAt)}
                  </span>
                </td>
                {actionContext ? (
                  <td className="py-3 pl-3 text-right">
                    <ActionMenu
                      organizationId={actionContext.organizationId}
                      repository={actionContext.repository}
                      capabilities={actionContext.capabilities}
                      targetType="issue"
                      number={issue.number}
                      title={issue.title}
                      state={issue.state === "OPEN" ? "open" : "closed"}
                      updatedAt={issue.remoteUpdatedAt}
                    />
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="bulk-action-title"
        className="m-auto w-[min(94vw,720px)] rounded-md border border-rule bg-paper p-0 text-ink backdrop:bg-ink/30"
      >
        <div className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
          <div>
            <h2 id="bulk-action-title" className="text-sm font-semibold text-ink">
              Review bulk action
            </h2>
            <p className="mt-0.5 text-2xs text-ink-muted">
              {selectedCount} selected · {actionContext?.repository.fullName}
            </p>
            <p className="text-2xs text-ink-muted">
              Each issue is validated independently.
            </p>
          </div>
          <button
            type="button"
            onClick={closeDialog}
            aria-label="Close"
            className="grid size-8 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunk hover:text-ink"
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
          {error ? (
            <p role="alert" className="rounded-sm border-l-2 border-rust bg-rust-soft px-3 py-2 text-xs text-rust">
              {error}
            </p>
          ) : null}

          {pending && !preview && !result ? (
            <p className="text-xs text-ink-muted">Checking each selected issue…</p>
          ) : null}

          {preview && !result ? (
            <>
              <dl className="grid grid-cols-3 gap-3 border-b border-rule pb-3 text-xs">
                <div>
                  <dt className="text-2xs text-ink-muted">Eligible</dt>
                  <dd className="mt-1 text-lg font-semibold text-ink tabular">{preview.summary.eligible}</dd>
                </div>
                <div>
                  <dt className="text-2xs text-ink-muted">Skipped</dt>
                  <dd className="mt-1 text-lg font-semibold text-ink tabular">{preview.summary.skipped}</dd>
                </div>
                <div>
                  <dt className="text-2xs text-ink-muted">Rate budget left</dt>
                  <dd className="mt-1 text-lg font-semibold text-ink tabular">{preview.summary.rateLimitRemaining}</dd>
                </div>
              </dl>

              {preview.summary.eligible > preview.summary.rateLimitRemaining ? (
                <p className="mt-3 rounded-sm border-l-2 border-amber bg-amber-soft px-3 py-2 text-2xs text-amber">
                  This selection exceeds the remaining action budget for this minute.
                  Reduce it or wait before confirming.
                </p>
              ) : null}

              <ul className="mt-3 divide-y divide-rule">
                {preview.items.map((item) => (
                  <li key={item.number} className="flex items-start justify-between gap-3 py-2">
                    <div>
                      <p className="text-xs font-medium text-ink">#{item.number}</p>
                      <p className="text-2xs text-ink-muted">
                        {item.currentState ? `Current state: ${item.currentState}` : "Not found"}
                      </p>
                    </div>
                    <Tag tone={item.status === "eligible" ? "green" : "neutral"}>
                      {item.status}
                    </Tag>
                    {item.reason ? (
                      <p className="max-w-[42ch] text-2xs text-ink-muted">{item.reason}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {result ? (
            <>
              <div className="grid grid-cols-3 gap-3 border-b border-rule pb-3">
                {[
                  ["Queued", result.summary.queued],
                  ["Replayed", result.summary.replayed],
                  ["Skipped", result.summary.skipped]
                ].map(([labelText, value]) => (
                  <div key={labelText}>
                    <p className="text-2xs text-ink-muted">{labelText}</p>
                    <p className="mt-1 text-lg font-semibold text-ink tabular">{value}</p>
                  </div>
                ))}
              </div>
              <ul className="mt-3 divide-y divide-rule">
                {result.items.map((item) => (
                  <li key={item.number} className="flex items-start justify-between gap-3 py-2">
                    <div>
                      <p className="text-xs font-medium text-ink">#{item.number}</p>
                      {item.reason ? (
                        <p className="mt-0.5 text-2xs text-ink-muted">{item.reason}</p>
                      ) : null}
                    </div>
                    <Tag
                      tone={
                        item.status === "queued"
                          ? "amber"
                          : item.status === "replayed"
                            ? "blue"
                            : "neutral"
                      }
                    >
                      {item.status}
                    </Tag>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-2xs leading-relaxed text-ink-muted">
                Successful operations are not undone because another issue failed.
                Pending actions continue in the top-bar activity watcher.
              </p>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-rule px-5 py-3">
          {result && result.summary.skipped > 0 ? (
            <Button
              variant="secondary"
              onClick={() => {
                const numbers = new Set(
                  result.items
                    .filter((item) => item.status === "skipped")
                    .map((item) => item.number)
                );
                setSelected(numbers);
                void openPreview(numbers);
              }}
              disabled={pending}
            >
              Review skipped again
            </Button>
          ) : null}
          <Button variant="secondary" onClick={closeDialog} disabled={pending}>
            {result ? "Done" : "Cancel"}
          </Button>
          {preview && !result ? (
            <Button
              variant="accent"
              onClick={confirmBulk}
              disabled={
                pending ||
                preview.summary.eligible === 0 ||
                preview.summary.eligible > preview.summary.rateLimitRemaining
              }
            >
              {pending ? "Queueing…" : `Queue ${preview.summary.eligible} actions`}
            </Button>
          ) : null}
        </div>
      </dialog>
    </>
  );
}
