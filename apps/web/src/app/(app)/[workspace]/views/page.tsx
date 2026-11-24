import type { Metadata } from "next";

import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { SavedViewManager } from "@/components/views/saved-view-manager";
import { ButtonLink } from "@/components/ui/button";
import { listRepositories, getSavedViews } from "@/lib/api/queries";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };

export const metadata: Metadata = { title: "Saved views" };

export default async function SavedViewsPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug } = await params;
  const workspace = await resolveWorkspace(slug);
  const [issues, pulls, repositories] = await Promise.all([
    getSavedViews(workspace.id, "issues"),
    getSavedViews(workspace.id, "pull_requests"),
    listRepositories(workspace.id)
  ]);

  const repositoryNames = Object.fromEntries(
    repositories.map((repository) => [repository.id, repository.name])
  );
  const views = [...issues.items, ...pulls.items].sort(
    (a, b) => a.surface.localeCompare(b.surface) || a.name.localeCompare(b.name)
  );

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Saved views" }
        ]}
        title="Saved views"
        description="Reusable issue and pull-request filters. Personal views are yours; shared views are visible to every workspace member."
        meta={<MetaItem>{views.length} saved views</MetaItem>}
        actions={
          <ButtonLink href={route.issues(workspace.slug)} variant="secondary">
            Open issues
          </ButtonLink>
        }
      />

      <div className="mt-8">
        <SavedViewManager
          organizationId={workspace.id}
          workspaceSlug={workspace.slug}
          views={views}
          repositoryNames={repositoryNames}
        />
      </div>
    </>
  );
}
