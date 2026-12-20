import type { Metadata } from "next";
import Link from "next/link";

import { FilterBar, FilterField } from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { ActivityTabs } from "@/components/shell/activity-tabs";
import { PageHeader } from "@/components/shell/page-header";
import { WorkspaceActionUndo } from "@/components/actions/workspace-action-undo";
import { SectionHeading } from "@/components/ui/section-heading";
import { Tag } from "@/components/ui/tag";
import {
  getOrganizationMembers,
  getWorkspaceActions,
  listRepositories
} from "@/lib/api/queries";
import { formatRelativeTime } from "@/lib/dates";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };
type Query = {
  repositoryId?: string;
  batchId?: string;
  status?: string;
  action?: string;
  actorUserId?: string;
  targetType?: string;
  from?: string;
  to?: string;
  offset?: string;
};

const LIMIT = 25;

const tone = {
  pending: "amber",
  running: "amber",
  succeeded: "green",
  failed: "rust"
} as const;

const actions = [
  ["issue.close", "Close issue"],
  ["issue.reopen", "Reopen issue"],
  ["issue.assign", "Assign issue"],
  ["issue.unassign", "Unassign issue"],
  ["issue.add_label", "Add label"],
  ["issue.remove_label", "Remove label"],
  ["pull.close", "Close pull request"],
  ["pull.reopen", "Reopen pull request"]
] as const;

export const metadata: Metadata = { title: "Action history" };

export default async function ActionHistoryPage({
  params,
  searchParams
}: {
  params: Promise<Params>;
  searchParams: Promise<Query>;
}) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const workspace = await resolveWorkspace(slug);
  const offset = Math.max(0, Number.parseInt(query.offset ?? "0", 10) || 0);
  const status =
    query.status === "pending" ||
    query.status === "running" ||
    query.status === "succeeded" ||
    query.status === "failed"
      ? query.status
      : undefined;
  const action = actions.some(([value]) => value === query.action)
    ? query.action
    : undefined;
  const targetType =
    query.targetType === "issue" || query.targetType === "pull_request"
      ? query.targetType
      : undefined;
  const createdFrom = /^\d{4}-\d{2}-\d{2}$/.test(query.from ?? "")
    ? `${query.from}T00:00:00.000Z`
    : undefined;
  const createdTo = /^\d{4}-\d{2}-\d{2}$/.test(query.to ?? "")
    ? `${query.to}T23:59:59.999Z`
    : undefined;

  const [page, repositories, organization] = await Promise.all([
    getWorkspaceActions(workspace.id, {
      limit: LIMIT,
      offset,
      repositoryId: query.repositoryId,
      batchId: query.batchId,
      status,
      action,
      actorUserId: query.actorUserId,
      targetType,
      createdFrom,
      createdTo
    }),
    listRepositories(workspace.id),
    getOrganizationMembers(workspace.id)
  ]);

  const basePath = route.actions(workspace.slug);

  return (
    <>
      <PageHeader breadcrumbs={[]} title="Activity" description="Maintenance actions, outcomes and reversals."/>
      <ActivityTabs slug={slug}/>

      <div className="mt-6">
        <FilterBar action={basePath} resetHref={basePath}>
          <FilterField label="Repository">
            <select name="repositoryId" defaultValue={query.repositoryId ?? ""} className="field">
              <option value="">All repositories</option>
              {repositories.map((repository) => (
                <option key={repository.id} value={repository.id}>
                  {repository.fullName}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField label="Status">
            <select name="status" defaultValue={status ?? ""} className="field">
              <option value="">Any status</option>
              <option value="pending">Pending</option>
              <option value="running">Running</option>
              <option value="succeeded">Succeeded</option>
              <option value="failed">Failed</option>
            </select>
          </FilterField>
          <FilterField label="Action">
            <select name="action" defaultValue={action ?? ""} className="field">
              <option value="">Any action</option>
              {actions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField label="Target">
            <select name="targetType" defaultValue={targetType ?? ""} className="field">
              <option value="">Any target</option>
              <option value="issue">Issues</option>
              <option value="pull_request">Pull requests</option>
            </select>
          </FilterField>
          <FilterField label="Actor">
            <select name="actorUserId" defaultValue={query.actorUserId ?? ""} className="field">
              <option value="">Any actor</option>
              {(organization?.members ?? []).map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.user?.name ?? member.userId}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField label="From">
            <input type="date" name="from" defaultValue={query.from ?? ""} className="field" />
          </FilterField>
          <FilterField label="To">
            <input type="date" name="to" defaultValue={query.to ?? ""} className="field" />
          </FilterField>
        </FilterBar>
      </div>

      <section aria-labelledby="actions-heading" className="mt-8">
        <SectionHeading id="actions-heading" title="Maintenance actions" aside={page.total+" matching"} />
        {page.items.length === 0 ? (
          <p className="border-y border-rule py-5 text-sm text-ink-muted">
            No actions match this view.
          </p>
        ) : (
          <ol className="divide-y divide-rule">
            {page.items.map(entry=><li key={entry.id} className="py-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <Link href={route.action(slug,entry.id)} className="font-medium hover:underline">{entry.label} {entry.undoOfActionId ? "(reversal)" : ""} · {entry.repository.fullName} #{entry.target.number}</Link>
                  <p className="mt-1 text-sm text-ink-muted">{entry.actor.name??"Workspace member"} · {formatRelativeTime(entry.createdAt)}</p>
                </div>
                <Tag tone={tone[entry.status]}>{entry.status}</Tag>
              </div>
              {entry.error && <p className="mt-2 text-sm text-rust">{entry.error.message}</p>}
              <details className="mt-2 text-sm">
                <summary className="py-2 font-medium">Details{entry.undoAvailable?" and undo":""} ↓</summary>
                <a href={entry.target.htmlUrl} target="_blank" rel="noreferrer" className="underline">{entry.target.title} ↗</a>
                {entry.completedAt && <p className="my-2">Completed {formatRelativeTime(entry.completedAt)}</p>}
                <Link href={route.action(slug,entry.id)} className="my-3 block underline">Execution details and conversation history</Link>
                {entry.undoneByActionId && <Link href={route.action(slug,entry.undoneByActionId)} className="underline">View reversal</Link>}
                <WorkspaceActionUndo organizationId={workspace.id} action={entry}/>
              </details>
            </li>)}
          </ol>
        )}
        <Pagination
          basePath={basePath}
          params={{
            repositoryId: query.repositoryId,
            batchId: query.batchId,
            status,
            action,
            actorUserId: query.actorUserId,
            targetType,
            from: query.from,
            to: query.to
          }}
          offset={offset}
          limit={LIMIT}
          total={page.total}
        />
      </section>
    </>
  );
}
