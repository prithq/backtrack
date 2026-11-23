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
  const tone = score >= 80 ? "bg-green" : score >= 60 ? "bg-green" : score >= 40 ? "bg-amber" : "bg-rust";

  return (
    <div className="flex items-center justify-end gap-2 sm:justify-start">
      <span className="w-6 text-right text-xs font-medium text-ink tabular">{score}</span>
      <span
        className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-paper-inset sm:block"
        role="img"
        aria-label={`Health ${score} of 100, ${label}`}
      >
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${score}%` }} />
      </span>
      <span className="hidden w-[58px] text-2xs text-ink-muted lg:block">{label}</span>
    </div>
  );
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
    <div>
      <div className="hidden border-b border-rule pb-2 text-2xs font-medium text-ink-muted sm:grid sm:grid-cols-[minmax(0,2.4fr)_140px_70px_70px_120px] sm:gap-4">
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
                className="row-link group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3.5 pl-3 pr-2 sm:grid-cols-[minmax(0,2.4fr)_140px_70px_70px_120px]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-ink decoration-rule-strong underline-offset-2 group-hover:text-blue group-hover:underline">
                      {repository.name}
                    </span>
                    <span className="font-mono text-2xs text-ink-muted">
                      {repository.ownerLogin}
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
                  <p className="mt-0.5 truncate font-mono text-2xs text-ink-muted">
                    {repository.fullName}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 sm:hidden">
                    <StateLabel view={view} />
                    <span className="text-2xs text-ink-muted">
                      {view.metrics?.openIssues ?? 0} issues
                    </span>
                    <span className="text-2xs text-ink-muted">
                      {view.metrics?.openPullRequests ?? 0} PRs
                    </span>
                  </div>
                </div>

                <HealthCell view={view} />

                <div className="hidden text-right text-xs text-ink tabular sm:block">
                  {view.metrics?.openIssues ?? 0}
                </div>

                <div className="hidden text-right text-xs text-ink tabular sm:block">
                  {view.metrics?.openPullRequests ?? 0}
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

      <p className="mt-3 flex items-center gap-1.5 text-2xs text-ink-muted">
        <Icon name="clock" size={12} />
        Health appears after the first metric snapshot. Paused repositories keep
        their history but do not collect new data.
      </p>
    </div>
  );
}
