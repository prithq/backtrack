import type { Metadata } from "next";
import Link from "next/link";

import { AttentionList } from "@/components/repository/attention-list";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { SectionHeading } from "@/components/ui/section-heading";
import { Tag } from "@/components/ui/tag";
import { attentionCounts } from "@/lib/attention";
import { getWorkspaceDashboard } from "@/lib/dashboard";
import { formatRelativeTime } from "@/lib/dates";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };

export const metadata: Metadata = { title: "Maintenance insights" };

export default async function InsightsPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug } = await params;
  const workspace = await resolveWorkspace(slug);
  const dashboard = await getWorkspaceDashboard(workspace);
  const counts = attentionCounts(dashboard.attention);

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Maintenance insights" }
        ]}
        title="Maintenance insights"
        description="A workspace-level reading of attention, backlog pressure, and portfolio condition. Everything here is derived from the same persisted records as the repository pages."
        meta={
          <>
            <MetaItem>{dashboard.attention.length} attention items</MetaItem>
            <MetaItem>
              Last successful sync {formatRelativeTime(dashboard.lastSyncedAt)}
            </MetaItem>
          </>
        }
        actions={
          <ButtonLink href={route.workspace(workspace.slug)} variant="secondary">
            Back to overview
          </ButtonLink>
        }
      />

      <dl className="mt-6 grid grid-cols-2 overflow-hidden rounded-md border border-rule bg-paper lg:grid-cols-4">
        <div className="border-b border-rule px-4 py-4 sm:px-5 lg:border-b-0 lg:border-r">
          <dt className="text-2xs text-ink-muted">Act now</dt>
          <dd className="mt-1.5 text-2xl font-semibold text-ink tabular">{counts.now}</dd>
          <p className="mt-2 text-2xs text-ink-muted">Security or unowned for 30+ days</p>
        </div>
        <div className="border-b border-rule px-4 py-4 sm:px-5 lg:border-b-0 lg:border-r">
          <dt className="text-2xs text-ink-muted">This week</dt>
          <dd className="mt-1.5 text-2xl font-semibold text-ink tabular">{counts.soon}</dd>
          <p className="mt-2 text-2xs text-ink-muted">Unowned for 14+ days or waiting 7+</p>
        </div>
        <div className="px-4 py-4 sm:px-5 lg:border-r">
          <dt className="text-2xs text-ink-muted">Watch</dt>
          <dd className="mt-1.5 text-2xl font-semibold text-ink tabular">{counts.watch}</dd>
          <p className="mt-2 text-2xs text-ink-muted">Idle 60+ days or stale drafts</p>
        </div>
        <div className="px-4 py-4 sm:px-5">
          <dt className="text-2xs text-ink-muted">Scored repositories</dt>
          <dd className="mt-1.5 text-2xl font-semibold text-ink tabular">
            {dashboard.scores.length}
          </dd>
          <p className="mt-2 text-2xs text-ink-muted">Have at least one metric snapshot</p>
        </div>
      </dl>

      <section aria-labelledby="portfolio-heading" className="mt-12">
        <SectionHeading
          id="portfolio-heading"
          title="Portfolio comparison"
          description="Repository size is not normalised away; read the counts beside the index rather than ranking on a single number."
        />
        {dashboard.views.length === 0 ? (
          <p className="mt-5 text-sm text-ink-muted">No repositories are connected yet.</p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <caption className="sr-only">
                Repository condition, open work, stale work, and attention count.
              </caption>
              <thead>
                <tr className="border-b border-rule text-2xs text-ink-muted">
                  <th scope="col" className="py-2 pr-4 font-medium">Repository</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Index</th>
                  <th scope="col" className="py-2 pr-4 font-medium">State</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Open issues</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Open PRs</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Stale issues</th>
                  <th scope="col" className="py-2 text-right font-medium">Attention</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.views.map((view) => (
                  <tr key={view.repository.id} className="border-b border-rule/70">
                    <th scope="row" className="py-3 pr-4 text-left font-normal">
                      <Link
                        href={route.repository(workspace.slug, view.repository.name)}
                        className="font-medium text-ink underline-offset-2 hover:text-blue hover:underline"
                      >
                        {view.repository.name}
                      </Link>
                      <span className="mt-0.5 block font-mono text-2xs text-ink-muted">
                        {view.repository.fullName}
                      </span>
                    </th>
                    <td className="py-3 pr-4 text-right text-ink tabular">
                      {view.health?.score ?? "—"}
                    </td>
                    <td className="py-3 pr-4">
                      <Tag
                        tone={
                          view.health?.score === null || view.health?.score === undefined
                            ? "neutral"
                            : view.health.score >= 60
                              ? "green"
                              : view.health.score >= 40
                                ? "amber"
                                : "rust"
                        }
                      >
                        {view.health?.label ?? "No snapshot"}
                      </Tag>
                    </td>
                    <td className="py-3 pr-4 text-right text-ink tabular">
                      {view.metrics?.openIssues ?? 0}
                    </td>
                    <td className="py-3 pr-4 text-right text-ink tabular">
                      {view.metrics?.openPullRequests ?? 0}
                    </td>
                    <td className="py-3 pr-4 text-right text-ink tabular">
                      {view.metrics?.staleOpenIssues ?? 0}
                    </td>
                    <td className="py-3 text-right text-ink tabular">{view.attention}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="ledger-heading" className="mt-12">
        <SectionHeading
          id="ledger-heading"
          title="Attention ledger"
          aside={`${dashboard.attention.length} items`}
          description="Every item that currently matches a printed attention rule, strongest first."
        />
        <div className="mt-2">
          <AttentionList
            items={dashboard.attention}
            workspaceSlug={workspace.slug}
            showRepository
            showSeverity
          />
        </div>
      </section>

      <section aria-labelledby="planned-heading" className="mt-12">
        <SectionHeading
          id="planned-heading"
          title="Planned intelligence"
          description="What this surface deliberately does not do yet."
        />
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Notice tone="info" title="No AI summary is generated">
            There is no AI endpoint in the backend. The attention ledger and index are
            deterministic. Any future generated commentary must cite the persisted rows
            it reads and be labelled as generated.
          </Notice>
          <Notice tone="info" title="No saved views or notifications">
            These need a transport and a persistence contract that do not exist yet.
            The interface does not present them as available.
          </Notice>
        </div>
      </section>
    </>
  );
}
