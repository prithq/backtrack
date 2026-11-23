import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ActivityChart } from "@/components/charts/activity-chart";
import { BacklogBars } from "@/components/charts/backlog-bars";
import { DataTableToggle } from "@/components/charts/data-table-toggle";
import { HealthPlate } from "@/components/health/health-plate";
import { Icon } from "@/components/icons";
import { AttentionList } from "@/components/repository/attention-list";
import { ContributorList, contributorRowFrom } from "@/components/repository/contributor-list";
import { SyncPanel } from "@/components/repository/sync-panel";
import { VitalStrip } from "@/components/repository/vital-strip";
import { BranchMeta, MetaItem, PageHeader } from "@/components/shell/page-header";
import { Tabs } from "@/components/shell/tabs";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatePanel } from "@/components/ui/state-panel";
import { Status, Tag } from "@/components/ui/tag";
import { findRepositoryByName } from "@/lib/api/queries";
import { getRepositoryDetail } from "@/lib/dashboard";
import { formatDateTime, formatRelativeTime, formatShortDate } from "@/lib/dates";
import { route, repositoryTabs } from "@/lib/navigation";
import {
  buildActivitySeries,
  buildBacklog,
  buildFallbackVitals,
  buildVitals
} from "@/lib/view";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string; repo: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { repo } = await params;
  return { title: `${decodeURIComponent(repo)} — repository` };
}

export default async function RepositoryPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug, repo } = await params;
  const workspace = await resolveWorkspace(slug);
  const repository = await findRepositoryByName(workspace.id, repo);
  if (!repository) notFound();

  const detail = await getRepositoryDetail(workspace, repository);
  const points = detail.health.history;
  const evidence = detail.health.latest?.evidence;
  const vitals = detail.metrics
    ? buildVitals(detail.metrics, detail.history)
    : buildFallbackVitals(
        evidence?.openIssues ?? 0,
        evidence?.openPullRequests ?? 0,
        detail.contributorTotal
      );
  const activity = buildActivitySeries(detail.activity.items);
  const latestRun = detail.syncRuns[0];

  const stateNotice =
    detail.state === "paused"
      ? {
          title: `${repository.name} is paused`,
          body: "History is kept, but no new issues, reviews, or commits are collected until the repository is activated again or its installation is reinstated."
        }
      : detail.state === "removed"
        ? {
            title: `${repository.name} is no longer available`,
            body: "The GitHub App installation no longer grants access to this repository. Existing history remains readable."
          }
        : repository.isArchived
          ? {
              title: `${repository.name} is archived`,
              body: "GitHub has archived this repository. Stored history stays readable; new work is unlikely."
            }
          : null;

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Repositories", href: route.repositories(workspace.slug) },
          { label: repository.name }
        ]}
        title={repository.name}
        description={`Issues, pull requests, and contributor activity for ${repository.fullName}.`}
        meta={
          <>
            <MetaItem>
              <Icon name="repositories" size={12} />
              {repository.ownerLogin}
            </MetaItem>
            <MetaItem>
              {repository.isPrivate ? <Icon name="lock" size={12} /> : null}
              {repository.isPrivate ? "Private" : "Public"}
            </MetaItem>
            <BranchMeta branch={repository.defaultBranch} />
            <MetaItem>
              <Icon name="clock" size={12} />
              Synced {formatRelativeTime(repository.lastSuccessfulSyncAt ?? repository.lastSyncedAt)}
            </MetaItem>
            {repository.isArchived ? <Tag tone="neutral">Archived</Tag> : null}
          </>
        }
        actions={
          <>
            {detail.attention.summary.total > 0 ? (
              <Link
                href="#attention"
                className="inline-flex h-10 items-center gap-1.5 rounded-sm px-1 text-xs font-medium text-amber transition-colors hover:text-ink sm:h-8"
              >
                {detail.attention.summary.total} need attention
                <Icon name="arrowRight" size={13} />
              </Link>
            ) : null}
            <ButtonLink href={route.repositories(workspace.slug)} variant="secondary">
              All repositories
            </ButtonLink>
            <ButtonLink href={route.health(workspace.slug, repository.name)} variant="accent">
              Health report
            </ButtonLink>
          </>
        }
      >
        <div className="mt-5">
          <Tabs
            items={repositoryTabs(workspace.slug, repository.name)}
            label={`${repository.name} sections`}
          />
        </div>
      </PageHeader>

      {stateNotice ? (
        <div className="mt-6">
          <Notice tone="attention" title={stateNotice.title}>
            {stateNotice.body}
          </Notice>
        </div>
      ) : null}

      <div className="mt-6">
        <VitalStrip items={vitals} />
      </div>

      <div className="mt-6">
        {detail.health.latest && points.length > 0 ? (
          <HealthPlate
            health={detail.health.latest}
            points={points}
            workspaceSlug={workspace.slug}
            repositorySlug={repository.name}
            updatedLabel={`snapshot ${formatShortDate(detail.health.latest.snapshotDate)}`}
          />
        ) : (
          <StatePanel
            title="No metric snapshot yet"
            description="The repository is readable, but Backtrack has not written a metrics snapshot. Health and backlog composition stay empty until the first completed synchronization writes one."
            action={
              <ButtonLink href={route.settings(workspace.slug)} variant="secondary">
                Open synchronization controls
              </ButtonLink>
            }
            detail="No value is estimated from partially synchronized data."
          />
        )}
      </div>

      <div className="mt-10 grid gap-10 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.35fr)] xl:gap-12">
        <section id="attention" aria-labelledby="attention-heading" className="min-w-0 scroll-mt-24">
          <SectionHeading
            id="attention-heading"
            title="Needs attention"
            aside={`${detail.attention.summary.total} open`}
            description="Work where a decision, an owner, or a review unblocks something else."
          />
          <div className="mt-1">
            <AttentionList
              items={detail.attention.items}
              workspaceSlug={workspace.slug}
              showSeverity
            />
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-2xs leading-relaxed text-ink-muted">
            <Icon name="alert" size={12} className="mt-0.5 shrink-0 text-amber" />
            Ranked by severity and age. Each reason is printed; colour is never the
            only signal.
          </p>
        </section>

        <section aria-labelledby="activity-heading" className="min-w-0">
          <SectionHeading
            id="activity-heading"
            title="Issue flow"
            aside={activity ? `${activity.weeks.length} weeks` : "No events"}
            description="Opened against closed from the most recent activity records. A repository that closes at least as many issues as it opens holds its backlog steady."
          />
          {activity ? (
            <>
              <div className="pt-4">
                <ActivityChart data={activity} />
              </div>
              <DataTableToggle
                columns={["Week", "Opened", "Closed"]}
                rows={activity.weeks.map((week, index) => [
                  week,
                  activity.opened[index] ?? 0,
                  activity.closed[index] ?? 0
                ])}
                caption="Issues opened and closed per week in the recent activity feed"
              />
              <p className="mt-3 text-2xs text-ink-muted">
                Built from {activity.eventCount} recent activity records; older weeks
                may be incomplete.
              </p>
            </>
          ) : (
            <div className="pt-4">
              <StatePanel
                title="No activity recorded"
                description="The activity endpoint returned no issue or pull-request events. This usually means the first synchronization has not completed."
              />
            </div>
          )}
        </section>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12">
        <section aria-labelledby="backlog-heading">
          <SectionHeading
            id="backlog-heading"
            title="Backlog shape"
            aside={evidence ? `${evidence.openIssues} open` : "No snapshot"}
            description="The share of open work that is stale from the latest persisted snapshot. Old, unowned issues are the clearest sign of maintenance debt."
          />
          <div className="pt-5">
            {evidence ? (
              <BacklogBars backlog={buildBacklog(evidence)} />
            ) : (
              <p className="text-xs leading-relaxed text-ink-muted">
                No backlog composition exists until a metric snapshot is written.
              </p>
            )}
          </div>
        </section>

        <section aria-labelledby="contributors-heading">
          <SectionHeading
            id="contributors-heading"
            title="Contributors"
            aside={`${detail.contributorTotal} recorded`}
            description="People with recorded issues, reviews, comments, or commits in this repository."
          />
          <div className="pt-1">
            <ContributorList contributors={detail.contributors.map(contributorRowFrom)} />
          </div>
        </section>
      </div>

      <section aria-labelledby="sync-heading" className="mt-12">
        <SectionHeading
          id="sync-heading"
          title="Synchronization"
          aside={latestRun ? `run ${formatRelativeTime(latestRun.createdAt)}` : "No runs"}
        />
        <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <SyncPanel repository={repository} runs={detail.syncRuns} />
          <div className="rounded-sm border border-rule bg-paper-sunk px-4 py-3">
            <p className="flex items-center gap-2 text-xs font-medium text-ink">
              <Status tone="green" pulse={detail.state === "current"}>
                {detail.state === "current" ? "Collection current" : "Collection not current"}
              </Status>
            </p>
            <p className="mt-2 text-2xs leading-relaxed text-ink-muted">
              Last successful synchronization{" "}
              {formatDateTime(repository.lastSuccessfulSyncAt)}. A repository can be
              readable and still have no snapshot; the two states are shown
              separately on purpose.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
