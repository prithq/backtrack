import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { FilterBar, FilterField } from "@/components/data/filter-bar";
import { IssueTable } from "@/components/data/issue-table";
import { SavedViewsBar } from "@/components/views/saved-views-bar";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { StatePanel } from "@/components/ui/state-panel";
import { ButtonLink } from "@/components/ui/button";
import { getWorkspaceIssueQueue, WORKSPACE_ISSUE_LIMIT } from "@/lib/dashboard";
import { getSavedViews, listRepositories } from "@/lib/api/queries";
import { route } from "@/lib/navigation";
import { savedViewHref } from "@/lib/saved-views";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };
type Query = {
  state?: string;
  search?: string;
  sort?: string;
  repos?: string | string[];
  view?: string;
  offset?: string;
};

export const metadata: Metadata = { title: "Issues" };

const parseRepoParam = (value: string | string[] | undefined): string[] =>
  (Array.isArray(value) ? value : value ? value.split(",") : [])
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 50);

export default async function IssuesPage({
  params,
  searchParams
}: {
  params: Promise<Params>;
  searchParams: Promise<Query>;
}) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const workspace = await resolveWorkspace(slug);
  const [savedViews, repositories] = await Promise.all([
    getSavedViews(workspace.id, "issues"),
    listRepositories(workspace.id)
  ]);

  const repositoryNames = Object.fromEntries(
    repositories.map((repository) => [repository.id, repository.name])
  );
  const requestedRepositoryIds = parseRepoParam(query.repos);
  const filteredRepositoryIds = requestedRepositoryIds.filter((id) =>
    repositories.some((repository) => repository.id === id)
  );

  if (
    Object.keys(query).length === 0 &&
    savedViews.defaultViewId
  ) {
    const defaultView = savedViews.items.find(
      (view) => view.id === savedViews.defaultViewId
    );
    if (defaultView) {
      redirect(savedViewHref(defaultView, workspace.slug, repositoryNames));
    }
  }

  const state =
    query.state === "closed" || query.state === "all" || query.state === "open"
      ? query.state
      : "open";
  const sort =
    query.sort === "created_desc" ||
    query.sort === "created_asc" ||
    query.sort === "updated_desc"
      ? query.sort
      : "updated_desc";
  const search = query.search?.trim() ?? "";
  const queue = await getWorkspaceIssueQueue(
    workspace,
    state,
    search,
    requestedRepositoryIds.length > 0 ? filteredRepositoryIds : undefined,
    sort
  );
  const basePath = route.issues(workspace.slug);

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Issues" }
        ]}
        title="Issues"
        description="A cross-repository issue view, merged by the selected order. The API is repository-scoped, so this page reads a bounded page from each selected repository."
        meta={
          <MetaItem>
            {queue.totalKnown} matching across {queue.scannedRepositories}{" "}
            {queue.scannedRepositories === 1 ? "repository" : "repositories"}
          </MetaItem>
        }
        actions={
          <ButtonLink href={route.workspace(workspace.slug)} variant="secondary">
            Back to overview
          </ButtonLink>
        }
      />

      <SavedViewsBar
        organizationId={workspace.id}
        workspaceSlug={workspace.slug}
        surface="issues"
        views={savedViews.items}
        repositoryNames={repositoryNames}
        manageHref={route.savedViews(workspace.slug)}
      />

      <div className="mt-4">
        <FilterBar action={basePath} resetHref={basePath}>
          <FilterField label="State">
            <select name="state" defaultValue={state} className="field">
              <option value="open">Open</option>
              <option value="closed">Closed</option>
              <option value="all">All</option>
            </select>
          </FilterField>
          <FilterField label="Repositories">
            <select
              name="repos"
              multiple
              size={3}
              defaultValue={filteredRepositoryIds}
              className="field h-auto py-1"
            >
              {repositories.map((repository) => (
                <option key={repository.id} value={repository.id}>
                  {repository.name}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField label="Search">
            <input
              type="search"
              name="search"
              defaultValue={search}
              placeholder="Title or body"
              className="field"
            />
          </FilterField>
          <FilterField label="Sort">
            <select name="sort" defaultValue={sort} className="field">
              <option value="updated_desc">Last updated</option>
              <option value="created_desc">Newest first</option>
              <option value="created_asc">Oldest first</option>
            </select>
          </FilterField>
        </FilterBar>
      </div>

      {queue.items.length === 0 ? (
        <div className="mt-8">
          <StatePanel
            title={queue.repositories.length === 0 ? "No repositories connected" : "No issues match"}
            description={
              queue.repositories.length === 0
                ? "Install the GitHub App and activate a repository before issues can appear."
                : "No repository page included an issue matching this view. Adjust the filters or check synchronization."
            }
            action={
              <ButtonLink href={route.settings(workspace.slug)} variant="accent">
                Open workspace settings
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <>
          <div className="mt-5">
            <IssueTable items={queue.items} workspaceSlug={workspace.slug} showRepository />
          </div>
          <p className="mt-4 text-2xs leading-relaxed text-ink-muted">
            Showing up to {WORKSPACE_ISSUE_LIMIT} issues per repository, merged by the
            selected order. Open a repository to use full pagination and filters.
          </p>
        </>
      )}
    </>
  );
}
