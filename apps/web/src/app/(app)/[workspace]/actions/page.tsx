import type { Metadata } from "next";
import Link from "next/link";

import { FilterBar, FilterField } from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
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
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Action history" }
        ]}
        title="Action history"
        description="Every triage action requested in this workspace, including actor, target, status, and failure reason. Reversal actions are linked to the action they undo."
        meta={
          <MetaItem>
            {page.total} matching {page.total === 1 ? "action" : "actions"}
          </MetaItem>
        }
        actions={
          <ButtonLink href={route.issues(workspace.slug)} variant="secondary">
            Open issues
          </ButtonLink>
        }
      />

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
        <SectionHeading id="actions-heading" title="Actions" />
        {page.items.length === 0 ? (
          <p className="border-y border-rule py-5 text-sm text-ink-muted">
            No actions match this view.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-xs">
              <caption className="sr-only">Workspace action audit history.</caption>
              <thead>
                <tr className="border-b border-rule text-2xs text-ink-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">When</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Repository</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Target</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Action</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Actor</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Completed</th>
                  <th scope="col" className="py-2 text-right font-medium">Undo</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((entry) => (
                  <tr key={entry.id} className="border-b border-rule/70 align-top">
                    <td className="py-3 pr-3 text-2xs text-ink-muted">
                      <Link href={`${basePath}/${entry.id}`} className="hover:text-blue">
                        {formatRelativeTime(entry.createdAt)}
                      </Link>
                    </td>
                    <td className="py-3 pr-3 font-mono text-2xs text-ink-muted">
                      {entry.repository.fullName}
                    </td>
                    <td className="py-3 pr-3">
                      <a
                        href={entry.target.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-ink hover:text-blue hover:underline"
                      >
                        #{entry.target.number} {entry.target.title}
                      </a>
                    </td>
                    <td className="py-3 pr-3 text-ink-soft">
                      {entry.label}
                      {entry.undoOfActionId ? (
                        <span className="ml-1 text-2xs text-ink-muted">(reversal)</span>
                      ) : null}
                    </td>
                    <td className="py-3 pr-3 text-2xs text-ink-soft">
                      {entry.actor.name ?? entry.actor.id}
                    </td>
                    <td className="py-3 pr-3">
                      <Tag tone={tone[entry.status]}>{entry.status}</Tag>
                      {entry.error ? (
                        <p className="mt-1 max-w-[32ch] text-2xs text-rust">{entry.error.message}</p>
                      ) : null}
                    </td>
                    <td className="py-3 pr-3 text-2xs text-ink-muted">
                      {entry.completedAt
                        ? formatRelativeTime(entry.completedAt)
                        : "—"}
                    </td>
                    <td className="py-3 text-right text-2xs">
                      {entry.undoAvailable ? (
                        <span className="text-green">Available</span>
                      ) : entry.undoneByActionId ? (
                        <Link href={`${basePath}/${entry.undoneByActionId}`} className="text-blue hover:underline">
                          Undone
                        </Link>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
