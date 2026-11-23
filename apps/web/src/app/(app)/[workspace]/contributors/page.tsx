import type { Metadata } from "next";

import { ContributorList } from "@/components/repository/contributor-list";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatePanel } from "@/components/ui/state-panel";
import { ButtonLink } from "@/components/ui/button";
import { getWorkspaceContributorQueue, WORKSPACE_CONTRIBUTOR_LIMIT } from "@/lib/dashboard";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };

export const metadata: Metadata = { title: "Contributors" };

export default async function ContributorsPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug } = await params;
  const workspace = await resolveWorkspace(slug);
  const queue = await getWorkspaceContributorQueue(workspace);

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Contributors" }
        ]}
        title="Contributors"
        description="A cross-repository reading of who opens, reviews, comments, and commits. The aggregation is computed here because the API exposes contributors per repository."
        meta={
          <MetaItem>
            {queue.contributors.length} people across {queue.scannedRepositories}{" "}
            {queue.scannedRepositories === 1 ? "repository" : "repositories"}
          </MetaItem>
        }
        actions={
          <ButtonLink href={route.workspace(workspace.slug)} variant="secondary">
            Back to overview
          </ButtonLink>
        }
      />

      {queue.contributors.length === 0 ? (
        <div className="mt-8">
          <StatePanel
            title={
              queue.repositories.length === 0
                ? "No repositories connected"
                : "No contributor activity recorded"
            }
            description={
              queue.repositories.length === 0
                ? "Install the GitHub App and activate a repository before contributor load can appear."
                : "Contributor rows are written during synchronization. If every repository is unsynchronized, this list is empty on purpose."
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
          <section aria-labelledby="contributors-heading" className="mt-8">
            <SectionHeading
              id="contributors-heading"
              title="Contribution and review load"
              description="Counts are summed per GitHub account across the repositories read. Review work is shown beside commits, not hidden inside it."
            />
            <div className="mt-2">
              <ContributorList
                contributors={queue.contributors.map((person) => ({
                  login: person.login,
                  avatarUrl: person.avatarUrl,
                  issuesOpened: person.issuesOpened,
                  pullRequestsOpened: person.pullRequestsOpened,
                  reviewsSubmitted: person.reviewsSubmitted,
                  commentsCreated: person.commentsCreated,
                  commitsAuthored: person.commitsAuthored,
                  lastSeenAt: person.lastSeenAt,
                  repositories: person.repositories
                }))}
              />
            </div>
          </section>

          <p className="mt-8 max-w-[76ch] text-2xs leading-relaxed text-ink-muted">
            Showing up to {WORKSPACE_CONTRIBUTOR_LIMIT} contributors per repository
            before merging. Quiet periods are not failure: this is a record of
            activity, not an evaluation of a person.
          </p>
        </>
      )}
    </>
  );
}
