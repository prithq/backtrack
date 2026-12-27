import Link from "next/link";

import { Icon } from "@/components/icons";
import { Tag } from "@/components/ui/tag";
import { formatRelativeTime } from "@/lib/dates";
import { route } from "@/lib/navigation";
import type { RepositoryView } from "@/lib/view";

function StateLabel({ view }: { view: RepositoryView }) {
  if (view.state === "removed") {
    return (
      <span className="inline-flex items-center gap-1.5 text-2xs text-ink-muted">
        <span className="size-1.5 rounded-full bg-ink-faint" aria-hidden="true" />
        Removed
      </span>
    );
  }

  if (view.state === "paused") {
    return (
      <span className="inline-flex items-center gap-1.5 text-2xs text-amber">
        <span className="size-1.5 rounded-full bg-amber" aria-hidden="true" />
        Paused
      </span>
    );
  }

  if (view.state === "never-synced") {
    return (
      <span className="inline-flex items-center gap-1.5 text-2xs text-ink-muted">
        <span className="size-1.5 rounded-full bg-ink-faint" aria-hidden="true" />
        Not synced
      </span>
    );
  }

  return null;
}

function HealthCell({ view }: { view: RepositoryView }) {
  if (view.health?.score === null || view.health?.score === undefined) {
    return <span className="text-xs text-ink-muted">—</span>;
  }

  const score = view.health.score;
  const label = view.health.label ?? "Unknown";
  return <div className="text-right text-sm sm:text-left">
    <span className="font-semibold tabular">{score} <span className="font-normal text-ink-muted">/ 100</span></span>
    <span aria-hidden className="my-1 hidden h-1 w-24 overflow-hidden rounded-full bg-paper-inset sm:block">
      <span className="block h-full rounded-full bg-[#4174de]" style={{width: `${score}%`}} />
    </span>
    <span className="block text-xs text-ink-muted">{view.warnings.length ? "Check coverage" : label}</span>
  </div>;
}

export function PortfolioList({
  repositories,
  workspaceSlug
}: {
  repositories: RepositoryView[];
  workspaceSlug: string;
}) {
  if (repositories.length === 0) {
    return (
      <p className="border-y border-rule py-6 text-sm text-ink-muted">
        No repository has been synchronized into this workspace yet.
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-rule bg-paper">
      <div className="hidden rounded-t-lg border-b border-rule bg-paper-sunk px-4 py-3 text-2xs font-medium text-ink-muted sm:grid sm:grid-cols-[minmax(0,2.4fr)_140px_70px_70px_120px] sm:gap-4">
        <span>Repository</span>
        <span>Health</span>
        <span className="text-right">Issues</span>
        <span className="text-right">PRs</span>
        <span className="text-right">Last sync</span>
      </div>

      <ul>
        {repositories.map((view) => {
          const repository = view.repository;
          return (
            <li key={repository.id} className="border-b border-rule last:border-b-0">
              <Link
                href={route.repository(workspaceSlug, repository.name)}
                className="row-link group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 p-4 sm:grid-cols-[minmax(0,2.4fr)_140px_70px_70px_120px]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-base font-semibold text-ink decoration-rule-strong underline-offset-2 group-hover:text-blue group-hover:underline">
                      {repository.fullName}
                    </span>
                    {repository.isPrivate ? (
                      <Tag>
                        <Icon name="lock" size={10} />
                        Private
                      </Tag>
                    ) : null}
                    {view.attention > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-soft px-1.5 py-0.5 text-2xs font-medium text-amber">
                        {view.attention} need attention
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 sm:hidden">
                    <StateLabel view={view} />
                    <span className="text-2xs text-ink-muted">
                      {view.openIssues} issues
                    </span>
                    <span className="text-2xs text-ink-muted">
                      {view.openPullRequests} PRs
                    </span>
                  </div>
                </div>

                <HealthCell view={view} />

                <div className="hidden text-right text-xs text-ink tabular sm:block">
                  {view.openIssues}
                </div>

                <div className="hidden text-right text-xs text-ink tabular sm:block">
                  {view.openPullRequests}
                </div>

                <div className="hidden text-right sm:block">
                  {view.state === "paused" ||
                  view.state === "never-synced" ||
                  view.state === "removed" ? (
                    <StateLabel view={view} />
                  ) : (
                    <span className="text-2xs text-ink-muted">
                      {formatRelativeTime(repository.lastSuccessfulSyncAt ?? repository.lastSyncedAt)}
                    </span>
                  )}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>

      <p className="flex items-start gap-2 border-t border-rule p-4 text-xs text-ink-muted">
        <Icon name="clock" className="mt-1 shrink-0" size={14} />
        Health appears after the first metric snapshot. Paused repositories keep
        their history but do not collect new data.
      </p>
    </div>
  );
}
