import type { Metadata } from "next";

import { FilterBar, FilterField } from "@/components/data/filter-bar";
import { IssueTable } from "@/components/data/issue-table";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { StatePanel } from "@/components/ui/state-panel";
import { ButtonLink } from "@/components/ui/button";
import { getWorkspaceIssueQueue, WORKSPACE_ISSUE_LIMIT } from "@/lib/dashboard";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };
type Query = { state?: string; search?: string };

export const metadata: Metadata = { title: "Issues" };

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

  const state =
    query.state === "closed" || query.state === "all" || query.state === "open"
      ? query.state
      : "open";
  const search = query.search?.trim() ?? "";
  const queue = await getWorkspaceIssueQueue(workspace, state, search);
  const basePath = route.issues(workspace.slug);

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Issues" }
        ]}
        title="Issues"
        description="A cross-repository issue view, merged by last update. The API is repository-scoped, so this page reads a bounded page from every repository rather than pretending to have an aggregate endpoint."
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

      <div className="mt-6">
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
              defaultValue={search}
              placeholder="Title or body"
              className="field"
            />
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
            Showing up to {WORKSPACE_ISSUE_LIMIT} issues per repository, merged by last
            update. Open a repository to use full pagination and filters.
          </p>
        </>
      )}
    </>
  );
}
