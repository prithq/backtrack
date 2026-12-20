import type { Metadata } from "next";

import { Suspense } from "react";
import { TodayContext } from "@/components/inbox/today-context";
import { InboxClient } from "@/components/inbox/inbox-client";
import { getSession } from "@/lib/auth";
import { getInbox, listSyncRuns, getWorkspaceHealth, listRepositories } from "@/lib/api/queries";
import { route } from "@/lib/navigation";
import { resolveWorkspace } from "@/lib/workspace";

type Params = { workspace: string };
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const allowed = <T extends string>(value: string | undefined, values: readonly T[]): T | undefined =>
  value && (values as readonly string[]).includes(value) ? (value as T) : undefined;

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { workspace } = await params;
  return {
    title: "Today",
    alternates: { canonical: route.inbox(workspace) }
  };
}

export default async function InboxPage({
  params,
  searchParams
}: {
  params: Promise<Params>;
  searchParams: SearchParams;
}) {
  const { workspace: slug } = await params;
  const raw = await searchParams;
  const workspace = await resolveWorkspace(slug);
  const session = await getSession();

  const query = {
    state: allowed(first(raw.state), ["active", "deferred", "dismissed"] as const) ?? "active",
    kind: allowed(first(raw.kind), ["issue", "pull"] as const),
    severity: allowed(first(raw.severity), ["now", "soon", "watch"] as const),
    repositoryId: first(raw.repositoryId),
    view: first(raw.view),
    cursor: first(raw.cursor),
    limit: 30
  };

  const [inbox, health, inventory] = await Promise.all([
    getInbox(workspace.id, query),
    getWorkspaceHealth(workspace.id).catch(() => null),
    listRepositories(workspace.id).catch(() => null)
  ]);

  // Sync history is repository-scoped. Never fan out over a workspace.
  const scope = inventory?.filter((repo) => !query.repositoryId || repo.id === query.repositoryId);
  const repository = scope?.length === 1 ? scope[0] : undefined;
  const syncing = Boolean(
    repository &&
    query.state === "active" &&
    !query.cursor &&
    inbox.items.length === 0 &&
    (await listSyncRuns(workspace.id, repository.id)
      .then((runs) => runs.some((run) => run.status === "RUNNING" || run.status === "PENDING"))
      .catch(() => false))
  );

  const ready = new Set(
    health?.repositories
      .filter((row) => row.status === "ready" && row.repository.state === "current")
      .map((row) => row.repository.id)
  );
  return (
    <InboxClient
      key={JSON.stringify(query)}
      context={
        <Suspense fallback={<p role="status">Loading project context…</p>}>
          <TodayContext workspace={workspace} health={health} />
        </Suspense>
      }
      disconnected={inventory?.length === 0}
      incomplete={
        !inbox.summaryComplete ||
        inbox.scan.truncated ||
        !scope?.length ||
        scope.some(
          (repo) =>
            !repo.isActive ||
            repo.availability !== "AVAILABLE" ||
            repo.isArchived ||
            !repo.lastSuccessfulSyncAt
        ) ||
        scope.some((repo) => !ready.has(repo.id))
      }
      syncing={syncing}
      paginated={Boolean(query.cursor)}
      workspace={workspace}
      userId={session?.user.id ?? null}
      organizationId={workspace.id}
      initial={inbox}
      initialItemId={first(raw.item) ?? null}
      filters={{
        state: query.state,
        kind: query.kind,
        severity: query.severity,
        repositoryId: query.repositoryId,
        view: query.view
      }}
    />
  );
}
