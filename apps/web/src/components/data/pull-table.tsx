import Link from "next/link";

import { ActionMenu } from "@/components/actions/action-menu";
import { Icon } from "@/components/icons";
import { Tag } from "@/components/ui/tag";
import type { PullRequestListItem, Repository } from "@/lib/api/types";
import { formatRelativeTime } from "@/lib/dates";
import { route } from "@/lib/navigation";
import type { RowActionContext } from "@/components/data/issue-table";

function PullState({ pull }: { pull: PullRequestListItem }) {
  if (pull.draft) return <Tag tone="neutral">Draft</Tag>;
  if (pull.merged) return <Tag tone="purple">Merged</Tag>;
  if (pull.state === "OPEN") return <Tag tone="green">Open</Tag>;
  return <Tag tone="neutral">Closed</Tag>;
}

export function PullTable({
  items,
  workspaceSlug,
  showRepository = false,
  actionContext
}: {
  items: (PullRequestListItem & { repository?: Repository })[];
  workspaceSlug: string;
  showRepository?: boolean;
  actionContext?: RowActionContext;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-rule bg-paper-sunk px-4 py-8 text-center">
        <p className="text-sm font-medium text-ink">No pull requests match this view</p>
        <p className="mt-1 text-xs text-ink-muted">
          The API returned an empty page. Change the filters, or synchronize the
          repository if it has never completed a run.
        </p>
      </div>
    );
  }

  return (
    <div className="min-w-0 overflow-x-auto rounded-lg border border-rule">
      <table className="triage-table w-full min-w-[760px] border-collapse text-left text-xs">
        <caption className="sr-only">
          Pull requests with state, author, branches, size, and last update.
        </caption>
        <thead>
          <tr className="border-b border-rule text-2xs text-ink-muted">
            <th scope="col" className="py-2 pr-3 font-medium">State</th>
            <th scope="col" className="py-2 pr-3 font-medium">Pull request</th>
            <th scope="col" className="py-2 pr-3 font-medium">Branch</th>
            <th scope="col" className="py-2 pr-3 font-medium">Size</th>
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
          {items.map((pull) => (
            <tr key={`${pull.repository?.id ?? "repo"}-${pull.id}`} className="border-b border-rule/70 align-top">
              <td className="py-3 pr-3">
                <PullState pull={pull} />
              </td>
              <td className="py-3 pr-3">
                <div className="flex min-w-0 flex-col">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-mono text-2xs text-ink-muted">
                      #{pull.issue.number}
                    </span>
                    <a
                      href={pull.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-medium text-ink underline-offset-2 hover:text-blue hover:underline"
                    >
                      {pull.issue.title}
                    </a>
                  </span>
                  <span className="mt-0.5 text-2xs text-ink-muted">
                    {pull.author ? `@${pull.author.login}` : "Unknown author"} ·{" "}
                    {pull.commitsCount} commits · {pull.reviewCommentsCount} review comments
                  </span>
                </div>
              </td>
              <td className="py-3 pr-3 font-mono text-2xs text-ink-soft">
                {pull.headRef} → {pull.baseRef}
              </td>
              <td className="py-3 pr-3 text-2xs tabular">
                <span className="text-green">+{pull.additions}</span>{" "}
                <span className="text-rust">−{pull.deletions}</span>
                <span className="ml-1 text-ink-muted">/{pull.changedFiles} files</span>
              </td>
              {showRepository ? (
                <td className="py-3 pr-3">
                  {pull.repository ? (
                    <Link
                      href={route.repoPulls(workspaceSlug, pull.repository.name)}
                      className="font-mono text-2xs text-ink-muted hover:text-blue"
                    >
                      {pull.repository.fullName}
                    </Link>
                  ) : (
                    <span className="text-2xs text-ink-faint">—</span>
                  )}
                </td>
              ) : null}
              <td className="py-3 text-right text-2xs text-ink-muted">
                <span className="inline-flex items-center gap-1">
                  <Icon name="clock" size={11} />
                  {formatRelativeTime(pull.remoteUpdatedAt)}
                </span>
              </td>
              {actionContext ? (
                <td className="py-3 pl-3 text-right">
                  <ActionMenu
                    organizationId={actionContext.organizationId}
                    repository={actionContext.repository}
                    capabilities={actionContext.capabilities}
                    targetType="pull_request"
                    number={pull.issue.number}
                    title={pull.issue.title}
                    state={
                      pull.merged
                        ? "merged"
                        : pull.state === "OPEN"
                          ? "open"
                          : "closed"
                    }
                    updatedAt={pull.remoteUpdatedAt}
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
