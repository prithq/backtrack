import { cache } from "react";

import { ApiError } from "./client";
import { serverApiFetch, serverAuthFetch } from "./server";
import {
  installationsPath,
  queryString,
  repositoryPath,
  workspacePath,
  type QueryValue
} from "./paths";
import type {
  ActionCapabilities,
  ActionRecord,
  ActivityItem,
  ContributorListItem,
  InboxPage,
  Installation,
  InstallationReconciliation,
  IntelligenceMetadata,
  IssueListItem,
  MetricHistory,
  MetricSnapshot,
  OrganizationDetail,
  Page,
  PolicyEvaluationPage,
  PullRequestListItem,
  Repository,
  RepositoryPolicy,
  RepositoryAttention,
  RepositoryHealth,
  SavedViewList,
  SavedViewSurface,
  SyncRun,
  Workspace,
  WorkspaceActionList,
  WorkspaceAttention,
  WorkspaceHealth,
  WorkspaceInsights
} from "./types";

/**
 * Server-side read layer.
 *
 * Everything a server component needs is a plain function here. React `cache`
 * de-duplicates the calls a layout and its page make in the same request, so a
 * page never resolves the same workspace or repository twice.
 */

export const listWorkspaces = cache(async (): Promise<Workspace[]> =>
  serverApiFetch<Workspace[]>("/api/v1/workspaces")
);

export const getWorkspace = cache(async (organizationId: string): Promise<Workspace> =>
  serverApiFetch<Workspace>(workspacePath(organizationId))
);

/** Resolves a URL slug to the workspace the API says the caller belongs to. */
export const findWorkspaceBySlug = cache(async (slug: string): Promise<Workspace | null> => {
  const workspaces = await listWorkspaces();
  return workspaces.find((workspace) => workspace.slug === slug) ?? null;
});

export const listRepositories = cache(async (organizationId: string): Promise<Repository[]> =>
  serverApiFetch<Repository[]>(`${workspacePath(organizationId)}/repositories`)
);

export const getInbox = cache(
  async (
    organizationId: string,
    query: Record<string, QueryValue> = {}
  ): Promise<InboxPage> =>
    serverApiFetch<InboxPage>(
      `${workspacePath(organizationId)}/inbox${queryString(query)}`
    )
);

export const findRepositoryByName = cache(
  async (organizationId: string, name: string): Promise<Repository | null> => {
    const repositories = await listRepositories(organizationId);
    const normalized = decodeURIComponent(name).toLowerCase();

    return (
      repositories.find(
        (repository) =>
          repository.name.toLowerCase() === normalized ||
          repository.fullName.toLowerCase() === normalized
      ) ?? null
    );
  }
);

/** Metrics return 404 until the first snapshot exists; that is an empty state, not a failure. */
export const getLatestMetrics = cache(
  async (organizationId: string, repositoryId: string): Promise<MetricSnapshot | null> => {
    try {
      return await serverApiFetch<MetricSnapshot>(
        `${repositoryPath(organizationId, repositoryId)}/metrics${queryString({
          window: "30d",
          mode: "latest"
        })}`
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }
);

export const getMetricHistory = cache(
  async (organizationId: string, repositoryId: string): Promise<MetricSnapshot[]> => {
    const history = await serverApiFetch<MetricHistory>(
      `${repositoryPath(organizationId, repositoryId)}/metrics${queryString({
        mode: "history",
        window: "30d",
        limit: 365
      })}`
    );

    // The API orders newest first; charts and deltas read oldest first.
    return [...history.snapshots].reverse();
  }
);

export const listIssues = cache(
  async (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ): Promise<Page<IssueListItem>> =>
    serverApiFetch<Page<IssueListItem>>(
      `${repositoryPath(organizationId, repositoryId)}/issues${queryString(query)}`
    )
);

export const listPulls = cache(
  async (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ): Promise<Page<PullRequestListItem>> =>
    serverApiFetch<Page<PullRequestListItem>>(
      `${repositoryPath(organizationId, repositoryId)}/pulls${queryString(query)}`
    )
);

export const listContributors = cache(
  async (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ): Promise<Page<ContributorListItem>> =>
    serverApiFetch<Page<ContributorListItem>>(
      `${repositoryPath(organizationId, repositoryId)}/contributors${queryString(query)}`
    )
);

export const listActivity = cache(
  async (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ): Promise<Page<ActivityItem>> =>
    serverApiFetch<Page<ActivityItem>>(
      `${repositoryPath(organizationId, repositoryId)}/activity${queryString(query)}`
    )
);

export const listSyncRuns = cache(
  async (organizationId: string, repositoryId: string): Promise<SyncRun[]> =>
    serverApiFetch<SyncRun[]>(`${repositoryPath(organizationId, repositoryId)}/sync-runs`)
);

export const listInstallations = cache(
  async (organizationId: string): Promise<Installation[]> =>
    serverApiFetch<Installation[]>(installationsPath(organizationId))
);

export const getInstallationReconciliation = cache(
  async (
    organizationId: string,
    installationId: string
  ): Promise<InstallationReconciliation> =>
    serverApiFetch<InstallationReconciliation>(
      `${installationsPath(organizationId)}/${encodeURIComponent(installationId)}/reconciliation`
    )
);

export const getRepositoryHealth = cache(
  async (
    organizationId: string,
    repositoryId: string,
    window: "30d" | "90d" | "all" = "90d",
    historyLimit = 90
  ): Promise<RepositoryHealth> =>
    serverApiFetch<RepositoryHealth>(
      `${repositoryPath(organizationId, repositoryId)}/health${queryString({
        window,
        historyLimit
      })}`
    )
);

export const getWorkspaceHealth = cache(
  async (organizationId: string): Promise<WorkspaceHealth> =>
    serverApiFetch<WorkspaceHealth>(`${workspacePath(organizationId)}/health`)
);

export const getRepositoryAttention = cache(
  async (
    organizationId: string,
    repositoryId: string,
    limit = 100
  ): Promise<RepositoryAttention> =>
    serverApiFetch<RepositoryAttention>(
      `${repositoryPath(organizationId, repositoryId)}/attention${queryString({ limit })}`
    )
);

export const getWorkspaceAttention = cache(
  async (organizationId: string, limit = 100): Promise<WorkspaceAttention> =>
    serverApiFetch<WorkspaceAttention>(
      `${workspacePath(organizationId)}/attention${queryString({ limit })}`
    )
);

export const getIntelligenceMetadata = cache(
  async (organizationId: string): Promise<IntelligenceMetadata> =>
    serverApiFetch<IntelligenceMetadata>(
      `${workspacePath(organizationId)}/intelligence/metadata`
    )
);

export const getWorkspaceInsights = cache(
  async (organizationId: string, repositoryId?: string): Promise<WorkspaceInsights> =>
    serverApiFetch<WorkspaceInsights>(
      `${workspacePath(organizationId)}/intelligence/insights${queryString({
        repositoryId
      })}`
    )
);

export const getRepositoryPolicy = cache(
  async (organizationId: string, repositoryId: string): Promise<RepositoryPolicy> =>
    serverApiFetch<RepositoryPolicy>(
      `${repositoryPath(organizationId, repositoryId)}/policy`
    )
);

export const getPolicyEvaluations = cache(
  async (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ): Promise<PolicyEvaluationPage> =>
    serverApiFetch<PolicyEvaluationPage>(
      `${repositoryPath(organizationId, repositoryId)}/policy/evaluations${queryString(
        query
      )}`
    )
);

export const getWorkspaceActions = cache(
  async (
    organizationId: string,
    query: Record<string, QueryValue> = {}
  ): Promise<WorkspaceActionList> =>
    serverApiFetch<WorkspaceActionList>(
      `${workspacePath(organizationId)}/actions${queryString(query)}`
    )
);

export const getWorkspaceAction = cache(
  async (organizationId: string, actionId: string) =>
    serverApiFetch<ActionRecord>(
      `${workspacePath(organizationId)}/actions/${encodeURIComponent(actionId)}`
    )
);

export const getSavedViews = cache(
  async (
    organizationId: string,
    surface: SavedViewSurface,
    repositoryId?: string
  ): Promise<SavedViewList> =>
    serverApiFetch<SavedViewList>(
      `${workspacePath(organizationId)}/saved-views${queryString({
        surface,
        repositoryId
      })}`
    )
);

export const getActionCapabilities = cache(
  async (
    organizationId: string,
    repositoryId: string
  ): Promise<ActionCapabilities> =>
    serverApiFetch<ActionCapabilities>(
      `${repositoryPath(organizationId, repositoryId)}/actions/capabilities`
    )
);

/**
 * Better Auth's organization endpoint carries the member list. The Express API
 * has no member route, so this is the authoritative surface for settings.
 */
export const getOrganizationMembers = cache(
  async (organizationId: string): Promise<OrganizationDetail | null> => {
    try {
      return await serverAuthFetch<OrganizationDetail>(
        `/organization/get-full-organization${queryString({ organizationId })}`
      );
    } catch {
      return null;
    }
  }
);
