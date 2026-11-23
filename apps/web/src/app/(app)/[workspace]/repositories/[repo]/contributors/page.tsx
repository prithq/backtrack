import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ContributorList, contributorRowFrom } from "@/components/repository/contributor-list";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { Tabs } from "@/components/shell/tabs";
import { ButtonLink } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatePanel } from "@/components/ui/state-panel";
import { findRepositoryByName, listContributors } from "@/lib/api/queries";
import { route, repositoryTabs } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string; repo: string };
type Query = { includeBots?: string; offset?: string };

const LIMIT = 50;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { repo } = await params;
  return { title: `${decodeURIComponent(repo)} — contributors` };
}

export default async function RepositoryContributorsPage({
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

  const includeBots = query.includeBots === "true";
  const page = await listContributors(workspace.id, repository.id, {
    limit: LIMIT,
    offset: 0,
    includeBots: includeBots ? "true" : "false"
  });

  const totals = page.items.reduce(
    (sum, contributor) => ({
      reviews: sum.reviews + contributor.reviewsSubmitted,
      commits: sum.commits + contributor.commitsAuthored,
      issues: sum.issues + contributor.issuesOpened,
      pulls: sum.pulls + contributor.pullRequestsOpened
    }),
    { reviews: 0, commits: 0, issues: 0, pulls: 0 }
  );

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Repositories", href: route.repositories(workspace.slug) },
          { label: repository.name, href: route.repository(workspace.slug, repository.name) },
          { label: "Contributors" }
        ]}
        title="Contributors"
        description={`Recorded contribution and review load for ${repository.fullName}. Counts come from synchronized GitHub records, not from a scrape of the page.`}
        meta={<MetaItem>{page.total} contributors recorded</MetaItem>}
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

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-3">
        <p className="text-2xs text-ink-muted">
          {includeBots ? "Bots included" : "Bots excluded"} · showing up to {LIMIT}
        </p>
        <ButtonLink
          href={`${route.repoContributors(workspace.slug, repository.name)}${
            includeBots ? "" : "?includeBots=true"
          }`}
          variant="ghost"
          size="sm"
        >
          {includeBots ? "Hide bots" : "Include bots"}
        </ButtonLink>
      </div>

      {page.items.length === 0 ? (
        <div className="mt-8">
          <StatePanel
            title="No contributors recorded"
            description="Contributor rows are written during synchronization. If this repository has never completed a run, the list is empty on purpose."
            action={
              <ButtonLink href={route.settings(workspace.slug)} variant="secondary">
                Open synchronization controls
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <>
          <dl className="mt-6 grid grid-cols-2 overflow-hidden rounded-md border border-rule bg-paper sm:grid-cols-4">
            {[
              { label: "Reviews", value: totals.reviews },
              { label: "Commits", value: totals.commits },
              { label: "Issues opened", value: totals.issues },
              { label: "Pull requests", value: totals.pulls }
            ].map((item, index) => (
              <div
                key={item.label}
                className={`px-4 py-4 ${index > 0 ? "border-l border-rule" : ""}`}
              >
                <dt className="text-2xs text-ink-muted">{item.label}</dt>
                <dd className="mt-1.5 text-xl font-semibold text-ink tabular">{item.value}</dd>
              </div>
            ))}
          </dl>

          <section aria-labelledby="contributors-heading" className="mt-10">
            <SectionHeading
              id="contributors-heading"
              title="Contribution mix"
              description="Review and comment work is counted alongside commits so that invisible maintenance remains visible."
            />
            <div className="mt-2">
              <ContributorList contributors={page.items.map(contributorRowFrom)} />
            </div>
          </section>

          <p className="mt-8 max-w-[76ch] text-2xs leading-relaxed text-ink-muted">
            Quiet periods are not failure. This list is a record of activity, not an
            evaluation of a person, and it does not infer availability or intent.
          </p>
        </>
      )}
    </>
  );
}
