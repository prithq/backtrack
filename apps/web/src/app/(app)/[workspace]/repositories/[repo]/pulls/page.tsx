import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FilterBar, FilterField } from "@/components/data/filter-bar";
import { Pagination } from "@/components/data/pagination";
import { PullTable } from "@/components/data/pull-table";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { Tabs } from "@/components/shell/tabs";
import { SavedViewsBar } from "@/components/views/saved-views-bar";
import { ButtonLink } from "@/components/ui/button";
import {
  findRepositoryByName,
  getActionCapabilities,
  getSavedViews,
  listPulls,
  listRepositories
} from "@/lib/api/queries";
import { route, repositoryTabs } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string; repo: string };
type Query = {
  state?: string;
  author?: string;
  draft?: string;
  base?: string;
  sort?: string;
  offset?: string;
};

const LIMIT = 25;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { repo } = await params;
  return { title: `${decodeURIComponent(repo)} — pull requests` };
}

export default async function RepositoryPullsPage({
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
    query.state === "closed" ||
    query.state === "merged" ||
    query.state === "all" ||
    query.state === "open"
      ? query.state
      : "open";
  const draft =
    query.draft === "true" || query.draft === "false" ? query.draft : undefined;
  const offset = Math.max(0, Number.parseInt(query.offset ?? "0", 10) || 0);
  const sort =
    query.sort === "created_desc" ||
    query.sort === "created_asc" ||
    query.sort === "updated_desc"
      ? query.sort
      : "updated_desc";

  const [page, capabilities, savedViews, repositories] = await Promise.all([
    listPulls(workspace.id, repository.id, {
      state,
      draft,
      limit: LIMIT,
      offset,
      sort,
      author: query.author?.trim() || undefined,
      base: query.base?.trim() || undefined
    }),
    getActionCapabilities(workspace.id, repository.id),
    getSavedViews(workspace.id, "pull_requests", repository.id),
    listRepositories(workspace.id)
  ]);

  const repositoryNames = Object.fromEntries(
    repositories.map((entry) => [entry.id, entry.name])
  );
  const basePath = route.repoPulls(workspace.slug, repository.name);

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Repositories", href: route.repositories(workspace.slug) },
          { label: repository.name, href: route.repository(workspace.slug, repository.name) },
          { label: "Pull requests" }
        ]}
        title="Pull requests"
        description={`Review load for ${repository.fullName}. Draft state and review activity are shown, not inferred.`}
        meta={<MetaItem>{page.total} matching pull requests</MetaItem>}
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
        surface="pull_requests"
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
              <option value="merged">Merged</option>
              <option value="closed">Closed</option>
              <option value="all">All</option>
            </select>
          </FilterField>
          <FilterField label="Draft">
            <select name="draft" defaultValue={query.draft ?? ""} className="field">
              <option value="">Any</option>
              <option value="true">Drafts only</option>
              <option value="false">Ready only</option>
            </select>
          </FilterField>
          <FilterField label="Author">
            <input
              type="text"
              name="author"
              defaultValue={query.author ?? ""}
              placeholder="login"
              className="field"
            />
          </FilterField>
          <FilterField label="Base branch">
            <input
              type="text"
              name="base"
              defaultValue={query.base ?? ""}
              placeholder={repository.defaultBranch}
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
        <PullTable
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
          params={{ state, draft, author: query.author, base: query.base, sort }}
          offset={page.offset}
          limit={page.limit}
          total={page.total}
        />
      </div>
    </>
  );
}
