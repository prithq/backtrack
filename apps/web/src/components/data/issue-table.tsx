import Link from "next/link";

import { ActionMenu } from "@/components/actions/action-menu";
import { Icon } from "@/components/icons";
import { Tag } from "@/components/ui/tag";
import type { ActionCapabilities, IssueListItem, Repository } from "@/lib/api/types";
import { formatRelativeTime } from "@/lib/dates";
import { route } from "@/lib/navigation";

export interface RowActionContext {
  organizationId: string;
  repository: { id: string; name: string; fullName: string };
  capabilities: ActionCapabilities;
}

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
  if (items.length === 0) {
    return (
      <div className="rounded-sm border border-rule bg-paper-sunk px-4 py-8 text-center">
        <p className="text-sm font-medium text-ink">No issues match this view</p>
        <p className="mt-1 text-xs text-ink-muted">
          The API returned an empty page. Change the filters, or synchronize the
          repository if it has never completed a run.
        </p>
      </div>
    );
  }

  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-left text-xs">
        <caption className="sr-only">
          Issues with state, labels, assignee, and last update.
        </caption>
        <thead>
          <tr className="border-b border-rule text-2xs text-ink-muted">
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
                      className="font-medium text-ink underline-offset-2 hover:text-blue hover:underline"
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
                      className="inline-flex items-center gap-1 rounded-full border border-rule bg-paper-sunk px-1.5 py-0.5 text-[10px] text-ink-muted"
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
                    <span className="text-[10px] text-ink-muted">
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
  );
}
