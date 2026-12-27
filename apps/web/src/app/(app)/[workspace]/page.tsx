import Link from "next/link";
import { Suspense } from "react";
import { Icon, type IconName } from "@/components/icons";
import { Activity } from "@/components/dashboard/activity";
import {
  Automation,
  Greeting,
  ProjectPicker
} from "@/components/dashboard/controls";
import { MetricGrid } from "@/components/ui/metric-grid";
import { getInbox, getWorkspaceHealth } from "@/lib/api/queries";
import { getSession } from "@/lib/auth";
import { inboxHref } from "@/lib/inbox";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

export const metadata = { title: "Home" };

export default async function WorkspaceIndex({
  params,
  searchParams
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ project?: string }>;
}) {
  const { workspace: slug } = await params;
  const workspace = await resolveWorkspace(slug);
  const [session, query, health] = await Promise.all([
    getSession(),
    searchParams,
    getWorkspaceHealth(workspace.id).catch(() => null)
  ]);
  const repos = health?.repositories.map((row) => row.repository) ?? [];
  const selected = repos.find((r) => r.id === query.project);
  const project = selected ?? repos.find((r) => r.isActive) ?? repos[0];
  const rows = selected ? [selected] : repos;
  const metrics = new Map(
    health?.repositories.map((row) => [row.repository.id, row])
  );
  const snapshot = selected ? metrics.get(selected.id) : null;
  const available =
    health &&
    health.status !== "empty" &&
    (!selected || snapshot?.status !== "empty");
  const inbox = await getInbox(workspace.id, {
    state: "active",
    limit: 10,
    repositoryId: selected?.id
  }).catch(() => null);
  const filters = { state: "active" as const, repositoryId: selected?.id };
  const score = selected ? snapshot?.score : health?.summary.medianScore;
  const actions: [IconName, string, string][] = [
    ["repositories", "Connect a repository", route.settings(slug)],
    ["issues", "Triage issues", route.issues(slug)],
    ["pulls", "Review pull requests", route.pulls(slug)],
    ["star", "Open saved views", route.savedViews(slug)]
  ];
  return (
    <div className="home-grid">
      <div className="min-w-0">
        <header className="welcome">
          <Greeting name={session?.user.name.trim().split(/\s+/)[0]} />
          <p>
            {selected
              ? selected.fullName
              : "Here’s what’s happening across your repositories."}
          </p>
        </header>
        <MetricGrid
          metrics={[
            {
              label: "Needs attention",
              icon: "inbox",
              value: inbox?.summary.needsAttention ?? null,
              detail: inbox
                ? inbox.summary.totalActive + " active items"
                : "Inbox unavailable"
            },
            {
              label: "Open pull requests",
              icon: "pulls",
              value: available
                ? ((selected
                    ? snapshot?.openPullRequests
                    : health.summary.openPullRequests) ?? null)
                : null,
              detail: "Latest snapshot"
            },
            {
              label: "Open issues",
              icon: "issues",
              value: available
                ? ((selected
                    ? snapshot?.openIssues
                    : health.summary.openIssues) ?? null)
                : null,
              detail: "Latest snapshot"
            },
            {
              label: "Repository health",
              icon: "health",
              value: score ?? null,
              detail: selected ? "Index out of 100" : "Median out of 100"
            }
          ]}
        />
        {repos.length > 0 &&
          (!inbox?.summaryComplete ||
            health?.status !== "ready" ||
            rows.some((r) => r.state !== "current")) && (
            <p className="mt-3 text-xs text-amber">
              Coverage is incomplete.{" "}
              <Link className="underline" href={route.settings(slug)}>
                Check synchronization
              </Link>
            </p>
          )}
        <div className="home-pair">
          <section className="dash-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>
                Maintenance inbox{" "}
                {inbox && (
                  <span className="count">{inbox.summary.totalActive}</span>
                )}
              </h2>
              <Link
                href={inboxHref(slug, filters)}
                className="text-xs font-medium hover:underline"
              >
                View all ↗
              </Link>
            </div>
            <p>Issues and pull requests waiting on you.</p>
            <ul className="mt-3">
              {inbox?.items.slice(0, 4).map((item) => (
                <li key={item.id}>
                  <Link
                    className="inbox-preview"
                    href={inboxHref(slug, { ...filters, item: item.id })}
                  >
                    <Icon name={item.kind === "pull" ? "pulls" : "issues"} />
                    <span className="min-w-0">
                      <b className="block truncate font-semibold">
                        {item.title}
                      </b>
                      <span className="block truncate text-[13px] text-ink-muted">
                        {item.repository.name} #{item.number} ·{" "}
                        {item.reason.message}
                      </span>
                    </span>
                    <span className="priority" data-level={item.section}>
                      {item.section === "needs_attention"
                        ? "Now"
                        : item.section === "up_next"
                          ? "Up next"
                          : "Watch"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {!inbox ? (
              <p>Inbox unavailable.</p>
            ) : (
              !inbox.items.length && (
                <p>
                  {!health || repos.length
                    ? "No active items in this reading."
                    : "Connect a repository to fill your inbox."}
                </p>
              )
            )}
          </section>
          <Suspense fallback={<p role="status">Loading activity…</p>}>
            {health ? (
              <Activity workspace={workspace} project={project} />
            ) : (
              <section className="dash-card">
                <h2>Contribution activity</h2>
                <p>Project data is unavailable.</p>
              </section>
            )}
          </Suspense>
        </div>
        <section className="dash-card mt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2>Repository overview</h2>
              <p className="text-xs text-ink-muted">
                Latest synchronized project metrics
              </p>
            </div>
            {health && (
              <ProjectPicker
                slug={slug}
                selected={selected?.id ?? ""}
                projects={repos.map(({ id, fullName }) => ({ id, fullName }))}
              />
            )}
          </div>
          {!health ? (
            <p role="status">
              Repository data is unavailable.{" "}
              <a className="underline" href={route.workspace(slug)}>
                Retry
              </a>
            </p>
          ) : rows.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="project-summary">
                <thead>
                  <tr>
                    <th>Repository</th>
                    <th>Collection</th>
                    <th>Open PRs</th>
                    <th>Open issues</th>
                    <th>Health</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 6).map((repo) => {
                    const reading = metrics.get(repo.id);
                    const row = reading?.status === "empty" ? null : reading;
                    return (
                      <tr key={repo.id}>
                        <th scope="row">
                          <Link
                            className="hover:underline"
                            href={route.repository(slug, repo.name)}
                          >
                            {repo.fullName}
                          </Link>
                        </th>
                        <td data-label="Collection">
                          {repo.state === "removed"
                            ? "Unavailable"
                            : repo.state === "paused"
                              ? "Paused"
                              : repo.state === "never-synced"
                                ? "Pending"
                                : "Active"}
                        </td>
                        <td data-label="Open PRs">
                          {row?.openPullRequests ?? "—"}
                        </td>
                        <td data-label="Open issues">
                          {row?.openIssues ?? "—"}
                        </td>
                        <td data-label="Health">
                          {row?.score ?? "—"}{" "}
                          {row?.score != null && (
                            <meter
                              min="0"
                              max="100"
                              value={row.score}
                              aria-label={repo.name + " health"}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Link href={route.settings(slug)} className="mt-5 block underline">
              Connect your first repository
            </Link>
          )}
          {rows.length > 6 && (
            <Link href={route.repositories(slug)}>View all repositories ↗</Link>
          )}
        </section>
      </div>
      <aside className="home-tools">
        <section className="dash-card">
          <h2>Quick actions</h2>
          {actions.map(([icon, label, href]) => (
            <Link className="quick" href={href} key={href}>
              <Icon name={icon} size={17} />
              {label}
            </Link>
          ))}
        </section>
        <Automation href={route.autopilot(slug)} />
      </aside>
    </div>
  );
}
