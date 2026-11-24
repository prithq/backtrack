import "server-only";

import type {
  AttentionItem,
  ContributorListItem,
  Installation,
  IssueListItem,
  MetricSnapshot,
  PullRequestListItem,
  Repository,
  RepositoryAttention,
  RepositoryHealth,
  SyncRun,
  Workspace
} from "./api/types";
import {
  getMetricHistory,
  getRepositoryAttention,
  getRepositoryHealth,
  getWorkspaceAttention,
  getWorkspaceHealth,
  listActivity,
  listContributors,
  listInstallations,
  listIssues,
  listPulls,
  listRepositories,
  listSyncRuns
} from "./api/queries";
import {
  buildRepositoryView,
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
const ATTENTION_LEDGER_LIMIT = 100;

export interface RepositoryInventory {
  workspace: Workspace;
  repositories: Repository[];
  installations: Installation[];
  views: RepositoryView[];
}

/** Inventory-only variant used by the repository list page. */
export async function getRepositoryInventory(workspace: Workspace): Promise<RepositoryInventory> {
  const [repositories, installations, health] = await Promise.all([
    listRepositories(workspace.id),
    listInstallations(workspace.id),
    getWorkspaceHealth(workspace.id)
  ]);

  const healthById = new Map(
    health.repositories.map((entry) => [entry.repository.id, entry])
  );

  return {
    workspace,
    repositories,
    installations,
    views: repositories.map((repository) =>
      buildRepositoryView(repository, healthById.get(repository.id))
    )
  };
}

export interface WorkspaceDashboard {
  workspace: Workspace;
  repositories: Repository[];
  installations: Installation[];
  views: RepositoryView[];
  attention: AttentionItem[];
  attentionSummary: Awaited<ReturnType<typeof getWorkspaceAttention>>["summary"];
  health: Awaited<ReturnType<typeof getWorkspaceHealth>>;
  openIssues: number;
  openPullRequests: number;
  scores: number[];
  lastSyncedAt: string | null;
}

export async function getWorkspaceDashboard(workspace: Workspace): Promise<WorkspaceDashboard> {
  const [repositories, installations, health, attention] = await Promise.all([
    listRepositories(workspace.id),
    listInstallations(workspace.id),
    getWorkspaceHealth(workspace.id),
    getWorkspaceAttention(workspace.id, ATTENTION_LEDGER_LIMIT)
  ]);

  const healthById = new Map(
    health.repositories.map((entry) => [entry.repository.id, entry])
  );
  const attentionByRepository = new Map<string, number>();

  for (const item of attention.items) {
    attentionByRepository.set(
      item.repository.id,
      (attentionByRepository.get(item.repository.id) ?? 0) + 1
    );
  }

  const views = repositories.map((repository) =>
    buildRepositoryView(
      repository,
      healthById.get(repository.id),
      attentionByRepository.get(repository.id) ?? 0
    )
  );

  const scores = health.repositories
    .map((entry) => entry.score)
    .filter((score): score is number => score !== null);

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
    attention: attention.items,
    attentionSummary: attention.summary,
    health,
    openIssues: health.summary.openIssues,
    openPullRequests: health.summary.openPullRequests,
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
  health: RepositoryHealth;
  contributors: ContributorListItem[];
  contributorTotal: number;
  activity: Awaited<ReturnType<typeof listActivity>>;
  syncRuns: SyncRun[];
  attention: RepositoryAttention;
}

export async function getRepositoryDetail(
  workspace: Workspace,
  repository: Repository
): Promise<RepositoryDetail> {
  const [
    health,
    history,
    contributorPage,
    activity,
    syncRuns,
    installations,
    attention
  ] = await Promise.all([
    getRepositoryHealth(workspace.id, repository.id, "all", 90),
    getMetricHistory(workspace.id, repository.id),
    listContributors(workspace.id, repository.id, { limit: 25, offset: 0 }),
    listActivity(workspace.id, repository.id, { limit: 100, offset: 0 }),
    listSyncRuns(workspace.id, repository.id),
    listInstallations(workspace.id),
    getRepositoryAttention(workspace.id, repository.id, ATTENTION_LEDGER_LIMIT)
  ]);

  return {
    workspace,
    repository,
    installations,
    state: health.repository.state as RepositoryState,
    metrics: history.at(-1) ?? null,
    history,
    health,
    contributors: contributorPage.items,
    contributorTotal: contributorPage.total,
    activity,
    syncRuns,
    attention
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
  search = "",
  repositoryIds?: string[],
  sort: "updated_desc" | "created_desc" | "created_asc" = "updated_desc"
): Promise<WorkspaceIssueQueue> {
  const allRepositories = await loadRepositoryCollection(
    workspace,
    await listRepositories(workspace.id)
  );
  const repositories = repositoryIds
    ? allRepositories.filter((repository) => repositoryIds.includes(repository.id))
    : allRepositories;

  const pages = await Promise.all(
    repositories.map(async (repository) => ({
      repository,
      page: await listIssues(workspace.id, repository.id, {
        state,
        kind: "issues",
        limit: WORKSPACE_ISSUE_LIMIT,
        offset: 0,
        search: search || undefined,
        sort
      })
    }))
  );

  const items = pages
    .flatMap(({ repository, page }) =>
      page.items.map((item) => ({ ...item, repository }))
    )
    .sort((a, b) => {
      if (sort === "created_asc") {
        return new Date(a.remoteCreatedAt).getTime() - new Date(b.remoteCreatedAt).getTime();
      }
      if (sort === "created_desc") {
        return new Date(b.remoteCreatedAt).getTime() - new Date(a.remoteCreatedAt).getTime();
      }
      return new Date(b.remoteUpdatedAt).getTime() - new Date(a.remoteUpdatedAt).getTime();
    });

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
  state: "open" | "closed" | "merged" | "all" = "open",
  repositoryIds?: string[],
  sort: "updated_desc" | "created_desc" | "created_asc" = "updated_desc"
): Promise<WorkspacePullQueue> {
  const allRepositories = await loadRepositoryCollection(
    workspace,
    await listRepositories(workspace.id)
  );
  const repositories = repositoryIds
    ? allRepositories.filter((repository) => repositoryIds.includes(repository.id))
    : allRepositories;

  const pages = await Promise.all(
    repositories.map(async (repository) => ({
      repository,
      page: await listPulls(workspace.id, repository.id, {
        state,
        limit: WORKSPACE_PULL_LIMIT,
        offset: 0,
        sort
      })
    }))
  );

  const items = pages
    .flatMap(({ repository, page }) =>
      page.items.map((item) => ({ ...item, repository }))
    )
    .sort((a, b) => {
      if (sort === "created_asc") {
        return new Date(a.remoteCreatedAt).getTime() - new Date(b.remoteCreatedAt).getTime();
      }
      if (sort === "created_desc") {
        return new Date(b.remoteCreatedAt).getTime() - new Date(a.remoteCreatedAt).getTime();
      }
      return new Date(b.remoteUpdatedAt).getTime() - new Date(a.remoteUpdatedAt).getTime();
    });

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

  for (const { page } of pages) {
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
