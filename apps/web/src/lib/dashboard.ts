import "server-only";

import type {
  ContributorListItem,
  Installation,
  IssueListItem,
  MetricSnapshot,
  PullRequestListItem,
  Repository,
  SyncRun,
  Workspace
} from "./api/types";
import {
  getLatestMetrics,
  getMetricHistory,
  listActivity,
  listContributors,
  listInstallations,
  listIssues,
  listPulls,
  listRepositories,
  listSyncRuns
} from "./api/queries";
import { buildAttention, mergeAttention, type AttentionItem } from "./attention";
import { computeHealth, type HealthResult } from "./health";
import {
  buildRepositoryView,
  repositoryState,
  type RepositoryState,
  type RepositoryView
} from "./view";

/**
 * Page-level data assembly.
 *
 * The API exposes repository-scoped collections, not workspace aggregates. The
 * workspace pages fan out with bounded limits, merge deterministically, and
 * label the bound in the interface. Nothing is estimated silently.
 */

export const WORKSPACE_ISSUE_LIMIT = 25;
export const WORKSPACE_PULL_LIMIT = 25;
export const WORKSPACE_CONTRIBUTOR_LIMIT = 25;
const ATTENTION_SCAN_LIMIT = 100;

export interface RepositoryAttentionBundle {
  repository: Repository;
  metrics: MetricSnapshot | null;
  issues: IssueListItem[];
  pulls: PullRequestListItem[];
  attention: AttentionItem[];
}

async function loadRepositoryAttention(
  organizationId: string,
  repository: Repository
): Promise<RepositoryAttentionBundle> {
  const [metrics, issues, pulls] = await Promise.all([
    getLatestMetrics(organizationId, repository.id),
    listIssues(organizationId, repository.id, {
      state: "open",
      kind: "issues",
      limit: ATTENTION_SCAN_LIMIT,
      offset: 0
    }),
    listPulls(organizationId, repository.id, {
      state: "open",
      limit: ATTENTION_SCAN_LIMIT,
      offset: 0
    })
  ]);

  return {
    repository,
    metrics,
    issues: issues.items,
    pulls: pulls.items,
    attention: buildAttention(repository, issues.items, pulls.items)
  };
}

export interface RepositoryInventory {
  workspace: Workspace;
  repositories: Repository[];
  installations: Installation[];
  views: RepositoryView[];
}

/** Inventory-only variant used by the repository list page. */
export async function getRepositoryInventory(workspace: Workspace): Promise<RepositoryInventory> {
  const [repositories, installations] = await Promise.all([
    listRepositories(workspace.id),
    listInstallations(workspace.id)
  ]);

  const metrics = await Promise.all(
    repositories.map((repository) => getLatestMetrics(workspace.id, repository.id))
  );

  return {
    workspace,
    repositories,
    installations,
    views: repositories.map((repository, index) =>
      buildRepositoryView(repository, metrics[index] ?? null, installations)
    )
  };
}

export interface WorkspaceDashboard {
  workspace: Workspace;
  repositories: Repository[];
  installations: Installation[];
  views: RepositoryView[];
  attention: AttentionItem[];
  openIssues: number;
  openPullRequests: number;
  scores: number[];
  lastSyncedAt: string | null;
}

export async function getWorkspaceDashboard(workspace: Workspace): Promise<WorkspaceDashboard> {
  const [repositories, installations] = await Promise.all([
    listRepositories(workspace.id),
    listInstallations(workspace.id)
  ]);

  const bundles = await Promise.all(
    repositories.map((repository) => loadRepositoryAttention(workspace.id, repository))
  );

  const views = bundles.map((bundle) =>
    buildRepositoryView(
      bundle.repository,
      bundle.metrics,
      installations,
      bundle.attention.length
    )
  );

  const attention = mergeAttention(bundles.flatMap((bundle) => bundle.attention));
  const openIssues = views.reduce(
    (sum, view) => sum + (view.metrics?.openIssues ?? 0),
    0
  );
  const openPullRequests = views.reduce(
    (sum, view) => sum + (view.metrics?.openPullRequests ?? 0),
    0
  );
  const scores = views
    .map((view) => view.health?.score)
    .filter((score): score is number => score !== null && score !== undefined);

  const lastSyncedAt =
    repositories
      .map((repository) => repository.lastSuccessfulSyncAt ?? repository.lastSyncedAt)
      .filter((value): value is string => value !== null)
      .sort()
      .at(-1) ?? null;

  return {
    workspace,
    repositories,
    installations,
    views,
    attention,
    openIssues,
    openPullRequests,
    scores,
    lastSyncedAt
  };
}

export interface RepositoryDetail {
  workspace: Workspace;
  repository: Repository;
  installations: Installation[];
  state: RepositoryState;
  metrics: MetricSnapshot | null;
  history: MetricSnapshot[];
  health: HealthResult | null;
  issues: IssueListItem[];
  openIssueTotal: number;
  pulls: PullRequestListItem[];
  openPullTotal: number;
  contributors: ContributorListItem[];
  contributorTotal: number;
  activity: Awaited<ReturnType<typeof listActivity>>;
  syncRuns: SyncRun[];
  attention: AttentionItem[];
}

export async function getRepositoryDetail(
  workspace: Workspace,
  repository: Repository
): Promise<RepositoryDetail> {
  const [
    metrics,
    history,
    issuePage,
    pullPage,
    contributorPage,
    activity,
    syncRuns,
    installations
  ] = await Promise.all([
    getLatestMetrics(workspace.id, repository.id),
    getMetricHistory(workspace.id, repository.id),
    listIssues(workspace.id, repository.id, {
      state: "open",
      kind: "issues",
      limit: ATTENTION_SCAN_LIMIT,
      offset: 0
    }),
    listPulls(workspace.id, repository.id, {
      state: "open",
      limit: ATTENTION_SCAN_LIMIT,
      offset: 0
    }),
    listContributors(workspace.id, repository.id, { limit: 25, offset: 0 }),
    listActivity(workspace.id, repository.id, { limit: 100, offset: 0 }),
    listSyncRuns(workspace.id, repository.id),
    listInstallations(workspace.id)
  ]);

  return {
    workspace,
    repository,
    installations,
    state: repositoryState(repository, installations),
    metrics,
    history,
    health: metrics ? computeHealth(metrics) : null,
    issues: issuePage.items,
    openIssueTotal: issuePage.total,
    pulls: pullPage.items,
    openPullTotal: pullPage.total,
    contributors: contributorPage.items,
    contributorTotal: contributorPage.total,
    activity,
    syncRuns,
    attention: buildAttention(repository, issuePage.items, pullPage.items)
  };
}

export interface RepositoryIssue extends IssueListItem {
  repository: Repository;
}

export interface RepositoryPull extends PullRequestListItem {
  repository: Repository;
}

export interface RepositoryContributor extends ContributorListItem {
  repository: Repository;
}

async function loadRepositoryCollection(
  workspace: Workspace,
  repositories: Repository[]
): Promise<Repository[]> {
  if (repositories.length === 0) return [];
  return repositories;
}

export interface WorkspaceIssueQueue {
  repositories: Repository[];
  items: RepositoryIssue[];
  totalKnown: number;
  scannedRepositories: number;
}

export async function getWorkspaceIssueQueue(
  workspace: Workspace,
  state: "open" | "closed" | "all" = "open",
  search = ""
): Promise<WorkspaceIssueQueue> {
  const repositories = await loadRepositoryCollection(
    workspace,
    await listRepositories(workspace.id)
  );

  const pages = await Promise.all(
    repositories.map(async (repository) => ({
      repository,
      page: await listIssues(workspace.id, repository.id, {
        state,
        kind: "issues",
        limit: WORKSPACE_ISSUE_LIMIT,
        offset: 0,
        search: search || undefined
      })
    }))
  );

  const items = pages
    .flatMap(({ repository, page }) =>
      page.items.map((item) => ({ ...item, repository }))
    )
    .sort(
      (a, b) =>
        new Date(b.remoteUpdatedAt).getTime() - new Date(a.remoteUpdatedAt).getTime()
    );

  return {
    repositories,
    items,
    totalKnown: pages.reduce((sum, entry) => sum + entry.page.total, 0),
    scannedRepositories: pages.length
  };
}

export interface WorkspacePullQueue {
  repositories: Repository[];
  items: RepositoryPull[];
  totalKnown: number;
  scannedRepositories: number;
}

export async function getWorkspacePullQueue(
  workspace: Workspace,
  state: "open" | "closed" | "merged" | "all" = "open"
): Promise<WorkspacePullQueue> {
  const repositories = await loadRepositoryCollection(
    workspace,
    await listRepositories(workspace.id)
  );

  const pages = await Promise.all(
    repositories.map(async (repository) => ({
      repository,
      page: await listPulls(workspace.id, repository.id, {
        state,
        limit: WORKSPACE_PULL_LIMIT,
        offset: 0
      })
    }))
  );

  const items = pages
    .flatMap(({ repository, page }) =>
      page.items.map((item) => ({ ...item, repository }))
    )
    .sort(
      (a, b) =>
        new Date(b.remoteUpdatedAt).getTime() - new Date(a.remoteUpdatedAt).getTime()
    );

  return {
    repositories,
    items,
    totalKnown: pages.reduce((sum, entry) => sum + entry.page.total, 0),
    scannedRepositories: pages.length
  };
}

export interface AggregatedContributor {
  login: string;
  avatarUrl: string | null;
  repositories: number;
  issuesOpened: number;
  pullRequestsOpened: number;
  reviewsSubmitted: number;
  commentsCreated: number;
  commitsAuthored: number;
  lastSeenAt: string;
  firstSeenAt: string;
}

export interface WorkspaceContributorQueue {
  repositories: Repository[];
  contributors: AggregatedContributor[];
  scannedRepositories: number;
}

export async function getWorkspaceContributorQueue(
  workspace: Workspace
): Promise<WorkspaceContributorQueue> {
  const repositories = await loadRepositoryCollection(
    workspace,
    await listRepositories(workspace.id)
  );

  const pages = await Promise.all(
    repositories.map(async (repository) => ({
      repository,
      page: await listContributors(workspace.id, repository.id, {
        limit: WORKSPACE_CONTRIBUTOR_LIMIT,
        offset: 0
      })
    }))
  );

  const byLogin = new Map<string, AggregatedContributor>();

  for (const { repository, page } of pages) {
    for (const contributor of page.items) {
      const existing = byLogin.get(contributor.actor.login);

      if (!existing) {
        byLogin.set(contributor.actor.login, {
          login: contributor.actor.login,
          avatarUrl: contributor.actor.avatarUrl,
          repositories: 1,
          issuesOpened: contributor.issuesOpened,
          pullRequestsOpened: contributor.pullRequestsOpened,
          reviewsSubmitted: contributor.reviewsSubmitted,
          commentsCreated: contributor.commentsCreated,
          commitsAuthored: contributor.commitsAuthored,
          lastSeenAt: contributor.lastSeenAt,
          firstSeenAt: contributor.firstSeenAt
        });
        continue;
      }

      existing.repositories += 1;
      existing.issuesOpened += contributor.issuesOpened;
      existing.pullRequestsOpened += contributor.pullRequestsOpened;
      existing.reviewsSubmitted += contributor.reviewsSubmitted;
      existing.commentsCreated += contributor.commentsCreated;
      existing.commitsAuthored += contributor.commitsAuthored;

      if (contributor.lastSeenAt > existing.lastSeenAt) {
        existing.lastSeenAt = contributor.lastSeenAt;
      }
      if (contributor.firstSeenAt < existing.firstSeenAt) {
        existing.firstSeenAt = contributor.firstSeenAt;
      }
    }
  }

  const contributors = [...byLogin.values()].sort(
    (a, b) =>
      b.reviewsSubmitted +
        b.commitsAuthored +
        b.issuesOpened +
        b.pullRequestsOpened -
      (a.reviewsSubmitted + a.commitsAuthored + a.issuesOpened + a.pullRequestsOpened)
  );

  return {
    repositories,
    contributors,
    scannedRepositories: pages.length
  };
}

export function isRepositoryPaused(view: RepositoryView): boolean {
  return view.state === "paused";
}
