import type { Metadata } from "next";

import { PortfolioList } from "@/components/repository/portfolio-list";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { getRepositoryInventory } from "@/lib/dashboard";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };

export const metadata: Metadata = { title: "Repositories" };

export default async function RepositoriesPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug } = await params;
  const workspace = await resolveWorkspace(slug);
  const inventory = await getRepositoryInventory(workspace);
  const active = inventory.repositories.filter((repository) => repository.isActive).length;

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Repositories" }
        ]}
        title="Repositories"
        description={
          inventory.repositories.length === 0
            ? "No repositories are connected to this workspace yet."
            : "Every repository the GitHub App can see, including the ones that are paused or have never synchronized."
        }
        meta={
          <MetaItem>
            {inventory.repositories.length}{" "}
            {inventory.repositories.length === 1 ? "repository" : "repositories"} ·{" "}
            {active} collecting data
          </MetaItem>
        }
        actions={
          <ButtonLink href={route.settings(workspace.slug)} variant="secondary">
            Manage access
          </ButtonLink>
        }
      />

      {inventory.repositories.length === 0 ? (
        <div className="mt-10">
          <StatePanel
            title="Nothing to list yet"
            description="Repositories appear here after the GitHub App installation finishes and the first metadata reconciliation completes."
            action={
              <ButtonLink href={route.settings(workspace.slug)} variant="accent">
                Open workspace settings
              </ButtonLink>
            }
            detail="Nothing enters maintenance analysis merely because the App can read it. Activation is a separate, explicit choice."
          />
        </div>
      ) : (
        <div className="mt-8">
          <PortfolioList repositories={inventory.views} workspaceSlug={workspace.slug} />
        </div>
      )}
    </>
  );
}
