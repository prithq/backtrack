import Link from "next/link";
import type { Metadata } from "next";

import { PortfolioList } from "@/components/repository/portfolio-list";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { getRepositoryInventory } from "@/lib/dashboard";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };

export const metadata: Metadata = { title: "Projects" };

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
          { label: "Projects" }
        ]}
        title="Projects"
        meta={
          <MetaItem>
            {inventory.repositories.length}{" "}
            {inventory.repositories.length === 1 ? "repository" : "repositories"} ·{" "}
            {active} collecting data
          </MetaItem>
        }
        actions={
          <>
            <ButtonLink href={route.issues(slug)}>Issue triage</ButtonLink>
            <ButtonLink href={route.pulls(slug)}>Pull requests</ButtonLink>
            <ButtonLink href={route.settings(slug)}>Manage sync</ButtonLink>
          </>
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
          <div className="mt-5 flex flex-wrap gap-5 text-sm underline underline-offset-4">
            <Link href={route.comparison(slug)}>Compare projects</Link>
            <Link href={route.contributors(slug)}>All contributors</Link>
            <Link href={route.overview(slug)}>Workspace overview</Link>
          </div>
        </div>
      )}
    </>
  );
}
