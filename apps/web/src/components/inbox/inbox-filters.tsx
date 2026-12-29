"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useDisclosureMenu, closeMenu } from "@/components/ui/use-disclosure-menu";
import { Icon } from "@/components/icons";
import type { InboxSummary, InboxWorkflowState } from "@/lib/api/types";
import { inboxHref, viewLabel, type InboxFilterState } from "@/lib/inbox";

export function InboxViewTabs({
  slug,
  filters,
  summary
}: {
  slug: string;
  filters: InboxFilterState;
  summary: InboxSummary;
}) {
  const views: { state: InboxWorkflowState; count: number }[] = [
    { state: "active", count: summary.totalActive },
    { state: "deferred", count: summary.deferred },
    { state: "dismissed", count: summary.dismissed }
  ];

  return (
    <nav aria-label="Inbox views" className="flex flex-wrap items-center gap-x-3 sm:gap-x-5">
      {views.map((view) => {
        const current = filters.state === view.state;
        return (
          <Link
            key={view.state}
            href={inboxHref(slug, { ...filters, state: view.state, item: null })}
            aria-current={current ? "page" : undefined}
            className={`relative -mb-px inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-xs transition-colors ${
              current
                ? "border-ink font-medium text-ink"
                : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {viewLabel(view.state)}
            <span
              className={`tabular rounded-xs bg-paper-inset px-1.5 text-[12px] font-medium ${current ? "text-ink" : "text-ink-muted"}`}
            >
              {view.count}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

export function InboxFilters({
  slug,
  filters,
  repositories
}: {
  slug: string;
  filters: InboxFilterState;
  repositories: { id: string; fullName: string; isActive: boolean }[];
}) {
  const router = useRouter();
  const { menuProps } = useDisclosureMenu();
  const activeCount = [filters.kind, filters.severity, filters.repositoryId].filter(
    Boolean
  ).length;

  const apply = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => {
      const entry = data.get(name);
      return typeof entry === "string" && entry.length > 0 ? entry : undefined;
    };

    closeMenu(event.currentTarget.closest("details"));
    router.push(
      inboxHref(slug, {
        state: filters.state,
        kind: value("kind") as InboxFilterState["kind"],
        severity: value("severity") as InboxFilterState["severity"],
        repositoryId: value("repositoryId")
      })
    );
  };

  return (
    <details
      {...menuProps}
      className="group relative"
    >
      <summary className="inline-flex h-10 items-center gap-1.5 rounded-sm border border-rule bg-paper px-2.5 text-xs text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk">
        <Icon name="filter" size={13} className="text-ink-muted" />
        Filter
        {activeCount > 0 ? (
          <span className="grid size-5 place-items-center rounded-full bg-ink text-xs font-medium text-paper">
            {activeCount}
          </span>
        ) : null}
      </summary>

      <form
        onSubmit={apply}
        className="menu-panel left-0 w-[min(88vw,300px)] max-h-[65dvh] overflow-y-auto p-3"
        aria-label="Filter the inbox"
      >
        <div className="space-y-3">
          <label className="flex flex-col gap-1 text-2xs text-ink-muted">
            Repository
            <select
              name="repositoryId"
              defaultValue={filters.repositoryId ?? ""}
              className="field"
            >
              <option value="">All repositories</option>
              {repositories.map((repository) => (
                <option key={repository.id} value={repository.id}>
                  {repository.fullName}
                  {repository.isActive ? "" : " (paused)"}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-2xs text-ink-muted">
            Type
            <select name="kind" defaultValue={filters.kind ?? ""} className="field">
              <option value="">Issues and pull requests</option>
              <option value="issue">Issues</option>
              <option value="pull">Pull requests</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-2xs text-ink-muted">
            Priority
            <select name="severity" defaultValue={filters.severity ?? ""} className="field">
              <option value="">Any priority</option>
              <option value="now">Now</option>
              <option value="soon">Soon</option>
              <option value="watch">Watch</option>
            </select>
          </label>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-rule pt-3">
          <Link
            href={inboxHref(slug, { state: filters.state })}
            className="rounded-xs px-1 py-1 text-2xs text-ink-muted transition-colors hover:text-ink"
          >
            Reset
          </Link>
          <button
            type="submit"
            className="inline-flex h-7 items-center rounded-sm border border-blue bg-blue px-2.5 text-2xs font-medium text-paper transition-colors hover:border-blue-deep hover:bg-blue-deep"
          >
            Apply filters
          </button>
        </div>
      </form>
    </details>
  );
}
