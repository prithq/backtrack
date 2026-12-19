import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActionDetailWatcher } from "@/components/actions/action-detail-watcher";
import { WorkspaceActionUndo } from "@/components/actions/workspace-action-undo";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { Tag } from "@/components/ui/tag";
import { ApiError } from "@/lib/api/client";
import { getWorkspaceAction, getWorkspaceActions } from "@/lib/api/queries";
import { formatDateTime, formatRelativeTime } from "@/lib/dates";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string; actionId: string };

const tone = {
  pending: "amber",
  running: "amber",
  succeeded: "green",
  failed: "rust"
} as const;

export const metadata: Metadata = {title:"Action details"};

export default async function ActionDetailPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug, actionId } = await params;
  const workspace = await resolveWorkspace(slug);
  const action = await getWorkspaceAction(workspace.id, actionId).catch(error=>{
    if(error instanceof ApiError && error.status===404) notFound();
    throw error;
  });

  if (!action) notFound();

  const related = await getWorkspaceActions(workspace.id, {
    repositoryId: action.repository.id,
    targetNumber: action.target.number,
    limit: 10
  });

  const historyPath = route.actions(workspace.slug);

  return (
    <>
      <ActionDetailWatcher organizationId={workspace.id} action={action} />
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Action history", href: historyPath },
          { label: `#${action.target.number}` }
        ]}
        title={action.label}
        description={`${action.target.title} · ${action.repository.fullName}`}
        meta={
          <>
            <Tag tone={tone[action.status]}>{action.status}</Tag>
            <MetaItem>{action.actor.name ?? "Workspace member"}</MetaItem>
            <MetaItem>{formatRelativeTime(action.createdAt)}</MetaItem>
          </>
        }
        actions={
          <ButtonLink href={historyPath} variant="secondary">
            All actions
          </ButtonLink>
        }
      />

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)]">
        <section aria-labelledby="audit-heading">
          <SectionHeading id="audit-heading" title="Audit record" />
          <dl className="mt-4 divide-y divide-rule border-y border-rule text-xs">
            {[
              ["Repository", action.repository.fullName],
              ["Target", `#${action.target.number} ${action.target.title}`],
              ["Target state at request", action.target.stateAtRequest],
              ["Action", action.label],
              ["Status", action.status],
              ["Actor", action.actor.name ?? "Workspace member"],
              ["Created", formatDateTime(action.createdAt)],
              ["Started", formatDateTime(action.startedAt)],
              ["Completed", formatDateTime(action.completedAt)],
              ["Expected state", action.expectedState ?? "—"],
              [
                "Expected update",
                action.expectedUpdatedAt ? formatDateTime(action.expectedUpdatedAt) : "—"
              ]
            ].map(([label, value]) => (
              <div key={label} className="flex flex-wrap items-baseline justify-between gap-3 py-2.5">
                <dt className="text-ink-muted">{label}</dt>
                <dd className="text-right text-ink">{value}</dd>
              </div>
            ))}
          </dl>

          {action.request.login || action.request.label ? (
            <div className="mt-4 text-xs text-ink-soft">
              Requested change{" "}
              <span className="font-mono">
                {action.request.login ? `login=${action.request.login}` : ""}
                {action.request.label ? ` label=${action.request.label}` : ""}
              </span>
            </div>
          ) : null}

          {action.result ? (
            <div className="mt-4 rounded-sm border border-rule bg-paper-sunk px-3 py-2.5 text-xs">
              <p className="font-medium text-ink">Result</p>
              <p className="mt-1 text-ink-soft">
                {action.result.noop ? "Already in the requested state. " : ""}
                {action.result.state ? `State: ${action.result.state}. ` : ""}
                {action.result.login ? `Assignee: @${action.result.login}. ` : ""}
                {action.result.label ? `Label: ${action.result.label}.` : ""}
              </p>
            </div>
          ) : null}

          {action.error ? (
            <p className="mt-4 rounded-sm border-l-2 border-rust bg-rust-soft px-3 py-2 text-xs text-rust">
              {action.error.code}: {action.error.message}
            </p>
          ) : null}

          {action.undoOfActionId ? (
            <p className="mt-4 text-xs text-ink-soft">
              Reversal of{" "}
              <Link
                href={`${historyPath}/${action.undoOfActionId}`}
                className="font-medium text-blue hover:underline"
              >
                the original action
              </Link>
              .
            </p>
          ) : null}
          {action.undoneByActionId ? (
            <p className="mt-4 text-xs text-ink-soft">
              Undone by{" "}
              <Link
                href={`${historyPath}/${action.undoneByActionId}`}
                className="font-medium text-blue hover:underline"
              >
                a later reversal action
              </Link>
              .
            </p>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <a
              href={action.target.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center rounded-sm border border-rule bg-paper px-3 text-xs text-ink-soft hover:bg-paper-sunk"
            >
              Open on GitHub
            </a>
            <WorkspaceActionUndo organizationId={workspace.id} action={action} />
          </div>
        </section>

        <aside aria-labelledby="related-heading">
          <SectionHeading id="related-heading" title="Conversation history" />
          {related.items.length === 0 ? (
            <p className="mt-4 text-xs text-ink-muted">No other actions for this conversation.</p>
          ) : (
            <ul className="mt-3 divide-y divide-rule border-y border-rule">
              {related.items.map((entry) => (
                <li key={entry.id} className="py-2.5">
                  <Link
                    href={`${historyPath}/${entry.id}`}
                    className="flex items-center justify-between gap-2 text-xs hover:text-blue"
                  >
                    <span className="flex items-center gap-1.5">
                      <Tag tone={tone[entry.status]}>{entry.status}</Tag>
                      {entry.label}
                    </span>
                    <span className="text-2xs text-ink-muted">
                      {formatRelativeTime(entry.createdAt)}
                    </span>
                  </Link>
                  <p className="mt-0.5 text-2xs text-ink-muted">
                    {entry.actor.name ?? "Workspace member"}
                    {entry.undoOfActionId ? " · reversal" : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </>
  );
}
