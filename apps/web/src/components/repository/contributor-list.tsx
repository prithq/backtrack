import { Icon } from "@/components/icons";
import type { ContributorListItem } from "@/lib/api/types";
import { formatRelativeTime } from "@/lib/dates";

export interface ContributorRow {
  login: string;
  avatarUrl: string | null;
  issuesOpened: number;
  pullRequestsOpened: number;
  reviewsSubmitted: number;
  commentsCreated: number;
  commitsAuthored: number;
  lastSeenAt: string;
  repositories?: number;
}

export function contributorRowFrom(item: ContributorListItem): ContributorRow {
  return {
    login: item.actor.login,
    avatarUrl: item.actor.avatarUrl,
    issuesOpened: item.issuesOpened,
    pullRequestsOpened: item.pullRequestsOpened,
    reviewsSubmitted: item.reviewsSubmitted,
    commentsCreated: item.commentsCreated,
    commitsAuthored: item.commitsAuthored,
    lastSeenAt: item.lastSeenAt
  };
}

function total(row: ContributorRow): number {
  return row.reviewsSubmitted + row.commitsAuthored + row.issuesOpened + row.pullRequestsOpened;
}

export function ContributorList({ contributors }: { contributors: ContributorRow[] }) {
  if (contributors.length === 0) {
    return (
      <p className="border-b border-rule py-4 text-xs text-ink-muted">
        No contributor activity has been recorded for this repository yet.
      </p>
    );
  }

  const max = Math.max(1, ...contributors.map(total));

  return (
    <div>
      <ul>
        {contributors.map((person) => {
          const sum = total(person);
          return (
            <li
              key={person.login}
              className="flex items-center gap-3 border-b border-rule py-2.5 last:border-b-0"
            >
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full border border-rule bg-paper-sunk text-[10px] font-semibold text-ink-soft"
              >
                {person.login.slice(0, 2).toUpperCase()}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="truncate text-xs font-medium text-ink">@{person.login}</p>
                  {person.repositories !== undefined && person.repositories > 1 ? (
                    <span className="rounded-full border border-rule bg-paper-sunk px-1.5 py-px text-[10px] font-medium leading-4 text-ink-muted">
                      {person.repositories} repositories
                    </span>
                  ) : null}
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <span
                    className="flex h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-paper-inset"
                    role="img"
                    aria-label={`${person.commitsAuthored} commits, ${person.reviewsSubmitted} reviews, ${person.issuesOpened} issues, ${person.pullRequestsOpened} pull requests`}
                  >
                    <span
                      className="h-full bg-blue"
                      style={{ width: `${(person.commitsAuthored / max) * 100}%` }}
                    />
                    <span
                      className="h-full bg-purple"
                      style={{ width: `${(person.reviewsSubmitted / max) * 100}%` }}
                    />
                    <span
                      className="h-full bg-amber"
                      style={{ width: `${(person.issuesOpened / max) * 100}%` }}
                    />
                    <span
                      className="h-full bg-green"
                      style={{ width: `${(person.pullRequestsOpened / max) * 100}%` }}
                    />
                  </span>
                  <span className="text-[10px] text-ink-muted tabular">{sum}</span>
                </div>
              </div>

              <span className="hidden shrink-0 text-2xs text-ink-muted sm:block">
                {formatRelativeTime(person.lastSeenAt)}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-rule pt-3 text-2xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-blue" aria-hidden="true" /> Commits
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-purple" aria-hidden="true" /> Reviews
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-amber" aria-hidden="true" /> Issues
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-green" aria-hidden="true" /> Pull requests
        </span>
        <span className="ml-auto inline-flex items-center gap-1 text-ink-muted">
          <Icon name="clock" size={12} /> Last activity
        </span>
      </div>
    </div>
  );
}
