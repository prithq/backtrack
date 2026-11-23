import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DataTableToggle } from "@/components/charts/data-table-toggle";
import { HealthTrendChart } from "@/components/charts/health-trend-chart";
import { Icon } from "@/components/icons";
import { ComponentBar, HealthRuler } from "@/components/health/health-ruler";
import { BranchMeta, MetaItem, PageHeader } from "@/components/shell/page-header";
import { Tabs } from "@/components/shell/tabs";
import { ButtonLink } from "@/components/ui/button";
import { SectionHeading } from "@/components/ui/section-heading";
import { StatePanel } from "@/components/ui/state-panel";
import { Tag } from "@/components/ui/tag";
import { findRepositoryByName, getLatestMetrics, getMetricHistory } from "@/lib/api/queries";
import { formatDate, formatShortDate } from "@/lib/dates";
import { computeHealth, computeHealthHistory } from "@/lib/health";
import { route, repositoryTabs } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string; repo: string };
type Query = { window?: string };

const windows = [
  { key: "30d", label: "30 days", long: "30 days", days: 30 },
  { key: "90d", label: "90 days", long: "90 days", days: 90 },
  { key: "all", label: "All time", long: "all stored snapshots", days: null }
] as const;

type WindowKey = (typeof windows)[number]["key"];

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { repo } = await params;
  return { title: `${decodeURIComponent(repo)} — health` };
}

export default async function RepositoryHealthPage({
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

  const [metrics, history] = await Promise.all([
    getLatestMetrics(workspace.id, repository.id),
    getMetricHistory(workspace.id, repository.id)
  ]);

  const windowKey: WindowKey =
    query.window === "30d" || query.window === "all" || query.window === "90d"
      ? query.window
      : "90d";
  const windowMeta = windows.find((entry) => entry.key === windowKey) ?? windows[1];
  const cutoff =
    windowMeta.days === null
      ? null
      : new Date(Date.now() - windowMeta.days * 86_400_000).toISOString();

  const inWindow = cutoff
    ? history.filter((snapshot) => snapshot.snapshotDate >= cutoff)
    : history;
  const points = computeHealthHistory(inWindow);
  const health = metrics ? computeHealth(metrics) : null;
  const first = points[0];
  const last = points[points.length - 1];
  const delta = first && last ? last.score - first.score : 0;
  const signalWeight = health?.components
    .filter((component) => component.score !== null)
    .reduce((sum, component) => sum + component.weight, 0) ?? 0;

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: workspace.name, href: route.workspace(workspace.slug) },
          { label: "Repositories", href: route.repositories(workspace.slug) },
          { label: repository.name, href: route.repository(workspace.slug, repository.name) },
          { label: "Health" }
        ]}
        title="Maintenance index"
        description="A deterministic read on how quickly this repository triages, answers, reviews, and clears work — built only from persisted metric snapshots."
        meta={
          <>
            <MetaItem>{repository.fullName}</MetaItem>
            <MetaItem>
              Snapshot {metrics ? formatDate(metrics.snapshotDate) : "not written"}
            </MetaItem>
            <BranchMeta branch={repository.defaultBranch} />
          </>
        }
        actions={
          <ButtonLink
            href={route.repository(workspace.slug, repository.name)}
            variant="secondary"
          >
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

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-3">
        <p className="text-2xs text-ink-muted">
          {history.length} stored {history.length === 1 ? "snapshot" : "snapshots"} ·{" "}
          {points.length} in this window
        </p>
        <nav aria-label="Time window">
          <ul className="flex items-center gap-1">
            {windows.map((entry) => {
              const active = entry.key === windowKey;
              return (
                <li key={entry.key}>
                  <Link
                    href={`${route.health(workspace.slug, repository.name)}?window=${entry.key}`}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={`inline-flex h-8 items-center rounded-xs border px-2.5 text-2xs transition-colors ${
                      active
                        ? "border-blue bg-blue text-paper"
                        : "border-transparent text-ink-soft hover:border-rule-strong hover:bg-paper-raised"
                    }`}
                  >
                    {entry.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      {!metrics || !health || points.length === 0 || health.score === null ? (
        <div className="mt-8">
          <StatePanel
            title="No health history in this window"
            description="Backtrack needs at least one persisted metric snapshot inside the selected window. A readable repository with no snapshot is not treated as healthy."
            action={
              <>
                <ButtonLink
                  href={`${route.health(workspace.slug, repository.name)}?window=all`}
                  variant="accent"
                >
                  View all stored snapshots
                </ButtonLink>
                <ButtonLink
                  href={route.repository(workspace.slug, repository.name)}
                  variant="secondary"
                >
                  Back to repository
                </ButtonLink>
              </>
            }
            detail="No value is estimated from partial data. Missing samples lower confidence; they never become a score."
          />
        </div>
      ) : (
        <>
          <section
            aria-labelledby="health-report-heading"
            className="enter mt-6 overflow-hidden rounded-md border border-rule bg-paper p-5 sm:p-6 lg:p-8"
          >
            <div className="grid gap-10 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.3fr)] lg:gap-14">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 id="health-report-heading" className="text-xs font-semibold text-ink">
                    Maintenance index
                  </h2>
                  <span className="text-2xs text-ink-muted">{windowMeta.long}</span>
                </div>

                <div className="mt-7 flex flex-wrap items-end gap-x-7 gap-y-4">
                  <div className="flex items-start">
                    <span className="text-[4.5rem] font-semibold leading-[0.9] tracking-[-0.04em] text-ink tabular sm:text-[5.5rem]">
                      {health.score}
                    </span>
                    <span className="ml-2 mt-2 text-xs text-ink-muted">/ 100</span>
                  </div>
                  <div className="mb-2">
                    <Tag tone={health.score >= 60 ? "green" : health.score >= 40 ? "amber" : "rust"}>
                      {health.label}
                    </Tag>
                    <p className="mt-2 text-2xs text-ink-muted">
                      <span
                        className={`font-medium ${
                          delta > 0 ? "text-green" : delta < 0 ? "text-amber" : "text-ink-muted"
                        }`}
                      >
                        {delta >= 0 ? "↑" : "↓"} {Math.abs(delta)} points
                      </span>{" "}
                      over the window
                    </p>
                  </div>
                </div>

                <div className="mt-8">
                  <HealthRuler score={health.score} />
                </div>

                <dl className="mt-7 grid grid-cols-2 gap-5 border-t border-rule pt-5">
                  <div>
                    <dt className="text-2xs text-ink-muted">Data confidence</dt>
                    <dd className="mt-1 text-sm text-ink tabular">{health.confidence}%</dd>
                  </div>
                  <div>
                    <dt className="text-2xs text-ink-muted">Snapshots in window</dt>
                    <dd className="mt-1 text-sm text-ink tabular">{points.length}</dd>
                  </div>
                </dl>
              </div>

              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-xs font-semibold text-ink">Index over time</h3>
                  <span className="text-2xs text-ink-muted">
                    Green band is steady · axis follows the data
                  </span>
                </div>
                <div className="mt-3">
                  <HealthTrendChart points={points} height={246} />
                </div>
                <p className="mt-2 text-2xs leading-relaxed text-ink-muted">
                  The series ends {formatShortDate(points[points.length - 1]!.date)}. A
                  score is plotted only after a snapshot is written; gaps stay gaps.
                </p>
              </div>
            </div>

            <div className="mt-9 grid gap-x-8 gap-y-5 border-t border-rule pt-6 sm:grid-cols-2 lg:grid-cols-4">
              {health.components.map((component) => (
                <ComponentBar
                  key={component.key}
                  label={component.label}
                  score={component.score}
                  weight={component.weight}
                  definition={component.definition}
                />
              ))}
            </div>
          </section>

          <div className="mt-4">
            <DataTableToggle
              columns={["Date", "Index", "Open issues", "Stale", "Unassigned"]}
              rows={[...inWindow].reverse().map((snapshot) => {
                const point = computeHealth(snapshot).score;
                return [
                  formatDate(snapshot.snapshotDate),
                  point ?? "—",
                  snapshot.openIssues,
                  snapshot.staleOpenIssues,
                  snapshot.unassignedOpenIssues
                ];
              })}
              caption="Stored metric snapshots and the derived index for the selected window"
            />
          </div>

          <div className="mt-12 grid gap-12 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:gap-16">
            <section aria-labelledby="signals-heading" className="min-w-0">
              <SectionHeading
                id="signals-heading"
                title="What moves the number"
                aside={
                  health.weighted === null
                    ? "No weighted total"
                    : `${health.weighted.toFixed(1)} weighted`
                }
                description="Each signal is scored against a fixed threshold, multiplied by its weight, then renormalised over the samples that exist."
              />

              <div
                className="mt-5 overflow-x-auto"
                role="region"
                aria-label="Maintenance index signals"
                tabIndex={0}
              >
                <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                  <caption className="sr-only">
                    Each signal, its weight, score, and contribution to the weighted index.
                  </caption>
                  <thead>
                    <tr className="border-b border-rule text-2xs text-ink-muted">
                      <th scope="col" className="py-2 pr-4 font-medium">Signal</th>
                      <th scope="col" className="py-2 pr-4 text-right font-medium">Weight</th>
                      <th scope="col" className="py-2 pr-4 text-right font-medium">Score</th>
                      <th scope="col" className="py-2 text-right font-medium">Contribution</th>
                    </tr>
                  </thead>
                  <tbody>
                    {health.components.map((component) => (
                      <tr key={component.key} className="border-b border-rule/70 align-top">
                        <th scope="row" className="py-3 pr-4 font-normal">
                          <span className="block text-xs font-medium text-ink">
                            {component.label}
                          </span>
                          <span className="mt-0.5 block max-w-[42ch] text-2xs leading-relaxed text-ink-muted">
                            {component.definition}
                          </span>
                        </th>
                        <td className="py-3 pr-4 text-right text-ink-soft tabular">
                          {Math.round(component.weight * 100)}%
                        </td>
                        <td className="py-3 pr-4 text-right text-ink tabular">
                          {component.score ?? "No sample"}
                        </td>
                        <td className="py-3 text-right text-ink tabular">
                          {component.score === null
                            ? "—"
                            : (component.score * component.weight).toFixed(1)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" className="py-3 pr-4 text-left text-xs font-medium text-ink">
                        Weighted index
                      </th>
                      <td className="py-3 pr-4 text-right text-2xs text-ink-muted tabular">
                        {Math.round(signalWeight * 100)}% sampled
                      </td>
                      <td className="py-3 pr-4 text-right text-2xs text-ink-muted">—</td>
                      <td className="py-3 text-right text-xs font-medium text-ink tabular">
                        {health.weighted === null ? "—" : health.weighted.toFixed(1)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            <section aria-labelledby="reading-heading" className="min-w-0">
              <SectionHeading id="reading-heading" title="Reading the trend" />
              <p className="mt-4 text-xs leading-relaxed text-ink-soft">
                The index is a reading of responsiveness and backlog pressure, not a
                grade. A flat line can mean steady work or a repository that is not
                being read; check synchronization and the coverage below before drawing
                a conclusion.
              </p>
              <p className="mt-4 flex items-start gap-2 rounded-xs border-l-2 border-l-green bg-paper-raised px-3 py-2.5 text-2xs leading-relaxed text-ink-soft">
                <Icon name="check" size={13} className="mt-0.5 shrink-0 text-green" />
                Notes are not part of the API contract. The chart does not invent a
                reason for a movement, and no generated commentary is presented as live.
              </p>
              <p className="mt-4 text-2xs leading-relaxed text-ink-muted">
                Index inputs: open issues, unassigned issues, stale issues, median first
                issue response, and median first review. Weights: 35 / 30 / 20 / 15.
              </p>
            </section>
          </div>

          <section aria-labelledby="method-heading" className="mt-14 border-t border-rule pt-8">
            <h2 id="method-heading" className="text-xl font-semibold text-ink">
              How the index is calculated
            </h2>
            <div className="mt-4 grid gap-8 text-sm leading-relaxed text-ink-soft md:grid-cols-2">
              <div>
                <p>
                  Triage coverage is the share of open issues that already have an
                  assignee. First response compares the median first maintainer reply
                  with a three-day target. Review turnaround compares the median first
                  review with a two-day target. Backlog pressure is the share of open
                  issues that are not stale.
                </p>
                <p className="mt-3">
                  Each score is capped to 0–100, multiplied by its weight, summed, and
                  divided by the weight that had a usable sample. The result is rounded.
                  The same snapshot always produces the same number.
                </p>
              </div>
              <div>
                <p>
                  The derivation currently runs in the frontend over the API&apos;s
                  persisted <code className="font-mono text-2xs">RepositoryMetricSnapshot</code>{" "}
                  rows. It is deterministic and reproducible, but it is not yet a
                  server-owned endpoint. Moving it server-side is the next hardening
                  step.
                </p>
                <p className="mt-3">
                  Missing samples lower data confidence; they never become an estimate.
                  If a window has no snapshot, the report stays empty.
                </p>
              </div>
            </div>
            <div className="mt-6 border-t border-rule pt-4">
              <h3 className="text-xs font-medium text-ink">What this index does not measure</h3>
              <p className="mt-1 max-w-[90ch] text-xs leading-relaxed text-ink-muted">
                Code quality, security posture, release cadence, or maintainer
                wellbeing. It measures responsiveness and backlog pressure — the parts
                of maintenance visible in issue and review activity. Read it with the
                backlog shape and flow charts beside it, not as a grade.
              </p>
            </div>
          </section>
        </>
      )}
    </>
  );
}
