import type { Metadata } from "next";

import { FilterBar, FilterField } from "@/components/data/filter-bar";
import { PullTable } from "@/components/data/pull-table";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { getWorkspacePullQueue, WORKSPACE_PULL_LIMIT } from "@/lib/dashboard";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };
type Query = { state?: string };

export const metadata: Metadata = { title: "Pull requests" };

export default async function PullRequestsPage({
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
    query.state === "closed" ||
    query.state === "merged" ||
    query.state === "all" ||
    query.state === "open"
      ? query.state
      : "open";
  const queue = await getWorkspacePullQueue(workspace, state);
  const basePath = route.pulls(workspace.slug);

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Pull requests" }
        ]}
        title="Pull requests"
        description="Review load across repositories, merged by last update. Draft state and review counts come from synchronized records."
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
              <option value="merged">Merged</option>
              <option value="closed">Closed</option>
              <option value="all">All</option>
            </select>
          </FilterField>
        </FilterBar>
      </div>

      {queue.items.length === 0 ? (
        <div className="mt-8">
          <StatePanel
            title={
              queue.repositories.length === 0
                ? "No repositories connected"
                : "No pull requests match"
            }
            description={
              queue.repositories.length === 0
                ? "Install the GitHub App and activate a repository before pull requests can appear."
                : "No repository page included a pull request matching this view. Adjust the filter or check synchronization."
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
            <PullTable items={queue.items} workspaceSlug={workspace.slug} showRepository />
          </div>
          <p className="mt-4 text-2xs leading-relaxed text-ink-muted">
            Showing up to {WORKSPACE_PULL_LIMIT} pull requests per repository, merged by
            last update. Open a repository for full pagination and filters.
          </p>
        </>
      )}
    </>
  );
}
