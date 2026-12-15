import type { Metadata } from "next";
import Link from "next/link";

import { Icon } from "@/components/icons";
import { MaintenanceSignals } from "@/components/inbox/maintenance-signals";
import { AttentionList } from "@/components/repository/attention-list";
import { PortfolioList } from "@/components/repository/portfolio-list";
import { MetaItem, PageHeader } from "@/components/shell/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatePanel } from "@/components/ui/state-panel";
import { Status } from "@/components/ui/tag";
import { findWorkspaceBySlug, getWorkspaceInsights } from "@/lib/api/queries";
import { getWorkspaceDashboard } from "@/lib/dashboard";
import { formatRelativeTime } from "@/lib/dates";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { workspace: slug } = await params;
  const workspace = await findWorkspaceBySlug(slug);
  return { title: workspace?.name ?? "Workspace" };
}

export default async function WorkspaceOverviewPage({ params }: { params: Promise<Params> }) {
  const { workspace: slug } = await params;
  const workspace = await resolveWorkspace(slug);
  const [dashboard, insights] = await Promise.all([
    getWorkspaceDashboard(workspace),
    getWorkspaceInsights(workspace.id).catch(() => null)
  ]);
  const counts = dashboard.attentionSummary;
  const activeInstallations = dashboard.installations.filter(
    (installation) => installation.status === "ACTIVE"
  );
  const pausedInstallations = dashboard.installations.filter(
    (installation) => installation.status === "SUSPENDED"
  );
  const connected = dashboard.repositories.length;
  const active = dashboard.repositories.filter((repository) => repository.isActive).length;
  const scored = dashboard.scores.length;
  const medianHealth =
    scored === 0
      ? null
      : [...dashboard.scores].sort((a, b) => a - b)[Math.floor(scored / 2)] ?? null;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: workspace.name }]}
        title={workspace.name}
        description={
          connected === 0
            ? "No repositories are connected yet. Install the GitHub App and activate the ones you want Backtrack to read."
            : `${connected} ${connected === 1 ? "repository" : "repositories"}, ${active} collecting data. ${dashboard.attentionSummary.total} ${dashboard.attentionSummary.total === 1 ? "item needs" : "items need"} a decision or an owner.`
        }
        meta={
          <>
            {workspace.memberRole ? <MetaItem>{workspace.memberRole}</MetaItem> : null}
            <MetaItem>
              {dashboard.installations.length}{" "}
              {dashboard.installations.length === 1 ? "installation" : "installations"}
            </MetaItem>
            <MetaItem>
              <Icon name="clock" size={13} />
              Last successful sync {formatRelativeTime(dashboard.lastSyncedAt)}
            </MetaItem>
          </>
        }
        actions={
          <>
            <ButtonLink href={route.settings(workspace.slug)} variant="secondary">
              Workspace settings
            </ButtonLink>
            <ButtonLink href={route.settings(workspace.slug)} variant="accent">
              Connect repository
            </ButtonLink>
          </>
        }
      />

      {connected === 0 ? (
        <div className="mt-10">
          <StatePanel
            title="No repositories yet"
            description="Backtrack needs a GitHub App installation before it can read issues, pull requests, and activity. Nothing is collected until you choose which repositories to activate."
            action={
              <ButtonLink href={route.settings(workspace.slug)} variant="accent">
                Open workspace settings
              </ButtonLink>
            }
            detail="Installations are scoped to this workspace. Repository access can be changed at any time without deleting history."
          />
        </div>
      ) : (
        <>
          <dl className="mt-6 grid grid-cols-2 overflow-hidden rounded-md border border-rule bg-paper lg:grid-cols-4">
            <div className="border-b border-rule px-4 py-4 sm:px-5 lg:border-b-0 lg:border-r">
              <dt className="text-2xs text-ink-muted">Portfolio health</dt>
              <dd className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold leading-none tracking-[-0.03em] text-ink tabular">
                  {medianHealth ?? "—"}
                </span>
                <span className="text-2xs text-ink-muted">/ 100</span>
              </dd>
              <p className="mt-2 text-2xs text-ink-muted">
                Median across {scored} scored {scored === 1 ? "repository" : "repositories"}
              </p>
            </div>
            <div className="border-b border-rule px-4 py-4 sm:px-5 lg:border-b-0 lg:border-r">
              <dt className="text-2xs text-ink-muted">Open issues</dt>
              <dd className="mt-1.5 text-2xl font-semibold leading-none tracking-[-0.03em] text-ink tabular">
                {dashboard.openIssues}
              </dd>
              <p className="mt-2 text-2xs text-ink-muted">
                Latest metric snapshot per repository
              </p>
            </div>
            <div className="px-4 py-4 sm:px-5 lg:border-r">
              <dt className="text-2xs text-ink-muted">Open pull requests</dt>
              <dd className="mt-1.5 text-2xl font-semibold leading-none tracking-[-0.03em] text-ink tabular">
                {dashboard.openPullRequests}
              </dd>
              <p className="mt-2 text-2xs text-ink-muted">
                Across every repository with a snapshot
              </p>
            </div>
            <div className="px-4 py-4 sm:px-5">
              <dt className="text-2xs text-ink-muted">Needs attention</dt>
              <dd className="mt-1.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold leading-none tracking-[-0.03em] text-amber tabular">
                  {dashboard.attentionSummary.total}
                </span>
                <span className="text-2xs text-ink-muted">items</span>
              </dd>
              <p className="mt-2 text-2xs text-ink-muted">
                {counts.now} act now · {counts.soon} this week · {counts.watch} watch
              </p>
            </div>
          </dl>

          <section aria-labelledby="repositories-heading" className="mt-12">
            <SectionHeading
              id="repositories-heading"
              title="Repositories"
              aside={`${connected} connected · ${connected - active} not collecting`}
              description="Health appears after the first metric snapshot. Open counts are the latest known state."
            />
            <div className="mt-6">
              <PortfolioList repositories={dashboard.views} workspaceSlug={workspace.slug} />
            </div>
          </section>

          <MaintenanceSignals insights={insights} workspaceSlug={workspace.slug} />

          <div className="mt-14 grid gap-12 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] xl:gap-16">
            <section aria-labelledby="attention-heading" className="min-w-0">
              <SectionHeading
                id="attention-heading"
                title="Needs attention"
                aside={`${dashboard.attentionSummary.total} items`}
                description="Derived from open issues and pull requests: unassigned, security-labelled, stale, or waiting on review."
              />
              <div className="mt-2">
                <AttentionList
                  items={dashboard.attention.slice(0, 5)}
                  workspaceSlug={workspace.slug}
                  showRepository
                  showSeverity
                />
              </div>
              <Link
                href={route.insights(workspace.slug)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xs text-xs font-medium text-blue transition-colors hover:text-blue-deep"
              >
                Open every attention item
                <Icon name="arrowRight" size={14} />
              </Link>
            </section>

            <aside aria-labelledby="coverage-heading" className="min-w-0">
              <SectionHeading id="coverage-heading" title="Coverage" />
              <div className="mt-5">
                {pausedInstallations.length > 0 ? (
                  <Notice
                    tone="attention"
                    title={`${pausedInstallations[0]!.accountLogin} is suspended`}
                    action={
                      <Link
                        href={route.settings(workspace.slug)}
                        className="rounded-xs text-2xs font-medium text-amber underline-offset-2 hover:underline"
                      >
                        Reconnect
                      </Link>
                    }
                  >
                    The GitHub App installation was suspended. Health history is kept,
                    but no new data is collected.
                  </Notice>
                ) : dashboard.installations.length === 0 ? (
                  <Notice
                    tone="attention"
                    title="No GitHub App installation"
                    action={
                      <Link
                        href={route.settings(workspace.slug)}
                        className="rounded-xs text-2xs font-medium text-amber underline-offset-2 hover:underline"
                      >
                        Connect
                      </Link>
                    }
                  >
                    No repository can be read until the app is installed for this
                    workspace.
                  </Notice>
                ) : null}

                <dl className="mt-5 divide-y divide-rule border-y border-rule">
                  {[
                    {
                      label: "GitHub App",
                      value:
                        activeInstallations.length > 0
                          ? `${activeInstallations.length} active`
                          : "Not active"
                    },
                    { label: "Repositories", value: `${connected} total` },
                    {
                      label: "Collecting",
                      value: `${active} ${active === 1 ? "repository" : "repositories"}`
                    },
                    {
                      label: "Last successful sync",
                      value: formatRelativeTime(dashboard.lastSyncedAt)
                    },
                    {
                      label: "Attention rule",
                      value: "Derived from open work"
                    }
                  ].map((row) => (
                    <div key={row.label} className="flex items-baseline justify-between gap-4 py-2.5">
                      <dt className="text-xs text-ink-soft">{row.label}</dt>
                      <dd className="text-xs text-ink">{row.value}</dd>
                    </div>
                  ))}
                </dl>

                {activeInstallations.length > 0 ? (
                  <p className="mt-4 flex items-start gap-2 text-2xs leading-relaxed text-ink-muted">
                    <Status tone="green" pulse>
                      Collection enabled
                    </Status>
                  </p>
                ) : null}
                <p className="mt-2 text-2xs leading-relaxed text-ink-muted">
                  Webhooks arrive before the next scheduled sweep. Backtrack stores
                  the raw event before processing it, so a worker restart cannot lose
                  history.
                </p>
              </div>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
