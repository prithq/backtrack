import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FilterBar, FilterField } from "@/components/data/filter-bar";
import { IssueTable } from "@/components/data/issue-table";
import { Pagination } from "@/components/data/pagination";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { Tabs } from "@/components/shell/tabs";
import { SavedViewsBar } from "@/components/views/saved-views-bar";
import { ButtonLink } from "@/components/ui/button";
import {
  findRepositoryByName,
  getActionCapabilities,
  getSavedViews,
  listIssues,
  listRepositories
} from "@/lib/api/queries";
import { route, repositoryTabs } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string; repo: string };
type Query = {
  state?: string;
  search?: string;
  label?: string;
  author?: string;
  assignee?: string;
  sort?: string;
  offset?: string;
};

const LIMIT = 25;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { repo } = await params;
  return { title: `${decodeURIComponent(repo)} — issues` };
}

export default async function RepositoryIssuesPage({
  params,
  searchParams
}: {
  params: Promise<Params>;
  searchParams: Promise<Query>;
}) {
  const { workspace: slug, repo } = await params;
  const query = await searchParams;
  const workspace = await resolveWorkspace(slug);
  const repository = await findRepositoryByName(workspace.id, repo);
  if (!repository) notFound();

  const state =
    query.state === "closed" || query.state === "all" || query.state === "open"
      ? query.state
      : "open";
  const offset = Math.max(0, Number.parseInt(query.offset ?? "0", 10) || 0);
  const sort =
    query.sort === "created_desc" ||
    query.sort === "created_asc" ||
    query.sort === "updated_desc"
      ? query.sort
      : "updated_desc";

  const [page, capabilities, savedViews, repositories] = await Promise.all([
    listIssues(workspace.id, repository.id, {
      state,
      kind: "issues",
      limit: LIMIT,
      offset,
      sort,
      search: query.search?.trim() || undefined,
      label: query.label?.trim() || undefined,
      author: query.author?.trim() || undefined,
      assignee: query.assignee?.trim() || undefined
    }),
    getActionCapabilities(workspace.id, repository.id),
    getSavedViews(workspace.id, "issues", repository.id),
    listRepositories(workspace.id)
  ]);

  const repositoryNames = Object.fromEntries(
    repositories.map((entry) => [entry.id, entry.name])
  );
  const basePath = route.repoIssues(workspace.slug, repository.name);

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Repositories", href: route.repositories(workspace.slug) },
          { label: repository.name, href: route.repository(workspace.slug, repository.name) },
          { label: "Issues" }
        ]}
        title="Issues"
        description={`Issue records synchronized for ${repository.fullName}, excluding pull requests.`}
        meta={<MetaItem>{page.total} matching issues</MetaItem>}
        actions={
          <ButtonLink href={route.repository(workspace.slug, repository.name)} variant="secondary">
            Repository overview
          </ButtonLink>
        }
      >
        <div className="mt-6">
          <Tabs
            items={repositoryTabs(workspace.slug, repository.name)}
            label="Repository sections"
          />
        </div>
      </PageHeader>

      <SavedViewsBar
        organizationId={workspace.id}
        workspaceSlug={workspace.slug}
        surface="issues"
        repositoryId={repository.id}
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
          <FilterField label="Search">
            <input
              type="search"
              name="search"
              defaultValue={query.search ?? ""}
              placeholder="Title or body"
              className="field"
            />
          </FilterField>
          <FilterField label="Label">
            <input
              type="text"
              name="label"
              defaultValue={query.label ?? ""}
              placeholder="bug"
              className="field"
            />
          </FilterField>
          <FilterField label="Assignee">
            <input
              type="text"
              name="assignee"
              defaultValue={query.assignee ?? ""}
              placeholder="login"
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

      <div className="mt-5">
        <IssueTable
          items={page.items}
          workspaceSlug={workspace.slug}
          actionContext={{
            organizationId: workspace.id,
            repository: {
              id: repository.id,
              name: repository.name,
              fullName: repository.fullName
            },
            capabilities
          }}
        />
        <Pagination
          basePath={basePath}
          params={{
            state,
            search: query.search,
            label: query.label,
            assignee: query.assignee,
            author: query.author,
            sort
          }}
          offset={page.offset}
          limit={page.limit}
          total={page.total}
        />
      </div>
    </>
  );
}
