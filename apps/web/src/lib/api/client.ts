import {
  installationsPath,
  queryString,
  repositoryPath,
  workspacePath,
  type QueryValue
} from "./paths";
import type {
  ActionCapabilities,
  ActionList,
  ActionRecord,
  ActionRequest,
  ActivityItem,
  BulkActionRequest,
  BulkPreview,
  BulkResult,
  ContributorListItem,
  InstallStart,
  InboxDeferInput,
  InboxPage,
  InboxSession,
  Installation,
  IntelligenceDecision,
  IntelligenceDecisionInput,
  ItemIntelligence,
  IssueListItem,
  MetricHistory,
  MetricSnapshot,
  NotificationCategory,
  NotificationDismissResult,
  NotificationList,
  NotificationPreferences,
  NotificationPreference,
  NotificationReadAllResult,
  NotificationReadResult,
  NotificationReadState,
  Page,
  PolicyEvaluationPage,
  PolicyValidationResponse,
  PullRequestListItem,
  Repository,
  RepositoryPolicy,
  SavedView,
  SavedViewFilters,
  SavedViewList,
  SavedViewSurface,
  SavedViewVisibility,
  SyncRun,
  Workspace,
  WorkspaceActionList,
  WorkspaceInsights
} from "./types";

/**
 * Browser API client.
 *
 * - Same-origin cookies carry the Better Auth session; `credentials: "include"`
 *   is required because the API runs on port 4000 during local development.
 * - The API envelope is unwrapped once here. Callers never read `success`.
 * - Errors become one typed class so a form can distinguish "sign in again"
 *   from "the request failed".
 */

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers, ...rest } = options;

  const response = await fetch(`${API_URL}${path}`, {
    ...rest,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  if (response.status === 204) {
    return undefined as T;
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError("The API returned an unreadable response.", response.status, "BAD_RESPONSE");
  }

  if (!response.ok) {
    const error = payload as { message?: string; code?: string };
    throw new ApiError(
      error.message ?? "The request could not be completed.",
      response.status,
      error.code ?? "UNKNOWN"
    );
  }

  return (payload as { success: true; data: T }).data;
}

export const api = {
  listWorkspaces: () => apiFetch<Workspace[]>("/api/v1/workspaces"),

  createWorkspace: (input: { name: string; slug: string }) =>
    apiFetch<Workspace>("/api/v1/workspaces", { method: "POST", body: input }),

  getWorkspace: (organizationId: string) =>
    apiFetch<Workspace>(workspacePath(organizationId)),

  listInbox: (
    organizationId: string,
    query: Record<string, QueryValue> = {}
  ) =>
    apiFetch<InboxPage>(
      `${workspacePath(organizationId)}/inbox${queryString(query)}`
    ),

  getInboxSession: (organizationId: string, since: string) =>
    apiFetch<InboxSession>(
      `${workspacePath(organizationId)}/inbox/session${queryString({ since })}`
    ),

  getItemIntelligence: (organizationId: string, issueId: string) =>
    apiFetch<ItemIntelligence>(
      `${workspacePath(organizationId)}/intelligence/items/${encodeURIComponent(issueId)}`
    ),

  createIntelligenceDecision: (
    organizationId: string,
    issueId: string,
    idempotencyKey: string,
    input: IntelligenceDecisionInput
  ) =>
    apiFetch<IntelligenceDecision>(
      `${workspacePath(organizationId)}/intelligence/items/${encodeURIComponent(issueId)}/decisions`,
      {
        method: "POST",
        body: input,
        headers: { "Idempotency-Key": idempotencyKey }
      }
    ),

  getWorkspaceInsights: (organizationId: string, repositoryId?: string) =>
    apiFetch<WorkspaceInsights>(
      `${workspacePath(organizationId)}/intelligence/insights${queryString({
        repositoryId
      })}`
    ),

  getRepositoryPolicy: (organizationId: string, repositoryId: string) =>
    apiFetch<RepositoryPolicy>(
      `${repositoryPath(organizationId, repositoryId)}/policy`
    ),

  syncRepositoryPolicy: (organizationId: string, repositoryId: string) =>
    apiFetch<RepositoryPolicy>(
      `${repositoryPath(organizationId, repositoryId)}/policy/sync`,
      { method: "POST", body: {} }
    ),

  validateRepositoryPolicy: (
    organizationId: string,
    repositoryId: string,
    source: string
  ) =>
    apiFetch<PolicyValidationResponse>(
      `${repositoryPath(organizationId, repositoryId)}/policy/validate`,
      { method: "POST", body: { source } }
    ),

  getPolicyEvaluations: (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ) =>
    apiFetch<PolicyEvaluationPage>(
      `${repositoryPath(organizationId, repositoryId)}/policy/evaluations${queryString(
        query
      )}`
    ),

  evaluateRepositoryPolicy: (
    organizationId: string,
    repositoryId: string,
    idempotencyKey: string,
    limit = 25
  ) =>
    apiFetch<PolicyEvaluationPage>(
      `${repositoryPath(organizationId, repositoryId)}/policy/evaluate${queryString({
        limit
      })}`,
      {
        method: "POST",
        body: {},
        headers: { "Idempotency-Key": idempotencyKey }
      }
    ),

  deferInboxItem: (
    organizationId: string,
    issueId: string,
    input: InboxDeferInput
  ) =>
    apiFetch<{ id: string; state: "deferred"; deferUntil: string }>(
      `${workspacePath(organizationId)}/inbox/items/${encodeURIComponent(issueId)}/defer`,
      { method: "POST", body: input }
    ),

  dismissInboxItem: (
    organizationId: string,
    issueId: string,
    input: { reason?: string } = {}
  ) =>
    apiFetch<{ id: string; state: "dismissed" }>(
      `${workspacePath(organizationId)}/inbox/items/${encodeURIComponent(issueId)}/dismiss`,
      { method: "POST", body: input }
    ),

  restoreInboxItem: (organizationId: string, issueId: string) =>
    apiFetch<{ id: string; state: "active" }>(
      `${workspacePath(organizationId)}/inbox/items/${encodeURIComponent(issueId)}`,
      { method: "DELETE" }
    ),

  listRepositories: (organizationId: string) =>
    apiFetch<Repository[]>(`${workspacePath(organizationId)}/repositories`),

  getRepository: (organizationId: string, repositoryId: string) =>
    apiFetch<Repository>(repositoryPath(organizationId, repositoryId)),

  setRepositoryActive: (organizationId: string, repositoryId: string, isActive: boolean) =>
    apiFetch<Repository>(repositoryPath(organizationId, repositoryId), {
      method: "PATCH",
      body: { isActive }
    }),

  getMetrics: (organizationId: string, repositoryId: string, window = "30d") =>
    apiFetch<MetricSnapshot>(
      `${repositoryPath(organizationId, repositoryId)}/metrics?window=${encodeURIComponent(window)}`
    ),

  getMetricHistory: (organizationId: string, repositoryId: string, limit = 365) =>
    apiFetch<MetricHistory>(
      `${repositoryPath(organizationId, repositoryId)}/metrics${queryString({
        mode: "history",
        window: "30d",
        limit
      })}`
    ),

  listIssues: (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ) =>
    apiFetch<Page<IssueListItem>>(
      `${repositoryPath(organizationId, repositoryId)}/issues${queryString(query)}`
    ),

  listPulls: (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ) =>
    apiFetch<Page<PullRequestListItem>>(
      `${repositoryPath(organizationId, repositoryId)}/pulls${queryString(query)}`
    ),

  listContributors: (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ) =>
    apiFetch<Page<ContributorListItem>>(
      `${repositoryPath(organizationId, repositoryId)}/contributors${queryString(query)}`
    ),

  listActivity: (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ) =>
    apiFetch<Page<ActivityItem>>(
      `${repositoryPath(organizationId, repositoryId)}/activity${queryString(query)}`
    ),

  listSyncRuns: (organizationId: string, repositoryId: string) =>
    apiFetch<SyncRun[]>(`${repositoryPath(organizationId, repositoryId)}/sync-runs`),

  triggerSync: (organizationId: string, repositoryId: string, type: "initial" | "incremental" = "incremental") =>
    apiFetch<{ syncRunId: string; status: string; type: string }>(
      `${repositoryPath(organizationId, repositoryId)}/sync`,
      { method: "POST", body: { type } }
    ),

  listInstallations: (organizationId: string) =>
    apiFetch<Installation[]>(installationsPath(organizationId)),

  startInstallation: (organizationId: string, installationId?: string) =>
    apiFetch<InstallStart>(`${installationsPath(organizationId)}/start`, { method: "POST", body: { installationId } }),

  reconcileInstallation: (organizationId: string, installationId: string) =>
    apiFetch<{ added: number; updated: number; deactivated: number; total: number }>(
      `${installationsPath(organizationId)}/${encodeURIComponent(installationId)}/reconcile`,
      { method: "POST" }
    ),

  disconnectInstallation: (organizationId: string, installationId: string) =>
    apiFetch<null>(
      `${installationsPath(organizationId)}/${encodeURIComponent(installationId)}`,
      { method: "DELETE" }
    ),

  getActionCapabilities: (organizationId: string, repositoryId: string) =>
    apiFetch<ActionCapabilities>(
      `${repositoryPath(organizationId, repositoryId)}/actions/capabilities`
    ),

  listActions: (
    organizationId: string,
    repositoryId: string,
    query: Record<string, QueryValue> = {}
  ) =>
    apiFetch<ActionList>(
      `${repositoryPath(organizationId, repositoryId)}/actions${queryString(query)}`
    ),

  createAction: (
    organizationId: string,
    repositoryId: string,
    idempotencyKey: string,
    input: ActionRequest
  ) =>
    apiFetch<ActionRecord>(
      `${repositoryPath(organizationId, repositoryId)}/actions`,
      {
        method: "POST",
        body: input,
        headers: { "Idempotency-Key": idempotencyKey }
      }
    ),

  getAction: (organizationId: string, repositoryId: string, actionId: string) =>
    apiFetch<ActionRecord>(
      `${repositoryPath(organizationId, repositoryId)}/actions/${encodeURIComponent(actionId)}`
    ),

  undoAction: (
    organizationId: string,
    repositoryId: string,
    actionId: string,
    idempotencyKey: string
  ) =>
    apiFetch<ActionRecord>(
      `${repositoryPath(organizationId, repositoryId)}/actions/${encodeURIComponent(actionId)}/undo`,
      { method: "POST", body: {}, headers: { "Idempotency-Key": idempotencyKey } }
    ),

  previewBulk: (organizationId: string, repositoryId: string, input: BulkActionRequest) =>
    apiFetch<BulkPreview>(
      `${repositoryPath(organizationId, repositoryId)}/actions/bulk/preview`,
      { method: "POST", body: input }
    ),

  createBulk: (
    organizationId: string,
    repositoryId: string,
    idempotencyKey: string,
    input: BulkActionRequest
  ) =>
    apiFetch<BulkResult>(
      `${repositoryPath(organizationId, repositoryId)}/actions/bulk`,
      {
        method: "POST",
        body: input,
        headers: { "Idempotency-Key": idempotencyKey }
      }
    ),

  listWorkspaceActions: (
    organizationId: string,
    query: Record<string, QueryValue> = {}
  ) =>
    apiFetch<WorkspaceActionList>(
      `${workspacePath(organizationId)}/actions${queryString(query)}`
    ),

  getWorkspaceAction: (organizationId: string, actionId: string) =>
    apiFetch<ActionRecord>(
      `${workspacePath(organizationId)}/actions/${encodeURIComponent(actionId)}`
    ),

  undoWorkspaceAction: (
    organizationId: string,
    actionId: string,
    idempotencyKey: string
  ) =>
    apiFetch<ActionRecord>(
      `${workspacePath(organizationId)}/actions/${encodeURIComponent(actionId)}/undo`,
      { method: "POST", body: {}, headers: { "Idempotency-Key": idempotencyKey } }
    ),

  listSavedViews: (
    organizationId: string,
    surface: SavedViewSurface,
    repositoryId?: string
  ) =>
    apiFetch<SavedViewList>(
      `${workspacePath(organizationId)}/saved-views${queryString({
        surface,
        repositoryId
      })}`
    ),

  createSavedView: (
    organizationId: string,
    input: {
      name: string;
      description?: string | null;
      surface: SavedViewSurface;
      visibility: SavedViewVisibility;
      repositoryId?: string | null;
      filters: SavedViewFilters;
      makeDefault?: boolean;
    }
  ) =>
    apiFetch<SavedView>(`${workspacePath(organizationId)}/saved-views`, {
      method: "POST",
      body: input
    }),

  updateSavedView: (
    organizationId: string,
    viewId: string,
    input: {
      name?: string;
      description?: string | null;
      surface: SavedViewSurface;
      visibility?: SavedViewVisibility;
      repositoryId?: string | null;
      filters?: SavedViewFilters;
      makeDefault?: boolean;
    }
  ) =>
    apiFetch<SavedView>(
      `${workspacePath(organizationId)}/saved-views/${encodeURIComponent(viewId)}`,
      { method: "PATCH", body: input }
    ),

  deleteSavedView: (organizationId: string, viewId: string) =>
    apiFetch<null>(
      `${workspacePath(organizationId)}/saved-views/${encodeURIComponent(viewId)}`,
      { method: "DELETE" }
    ),

  duplicateSavedView: (organizationId: string, viewId: string) =>
    apiFetch<SavedView>(
      `${workspacePath(organizationId)}/saved-views/${encodeURIComponent(viewId)}/duplicate`,
      { method: "POST" }
    ),

  setDefaultSavedView: (organizationId: string, viewId: string) =>
    apiFetch<SavedView>(
      `${workspacePath(organizationId)}/saved-views/${encodeURIComponent(viewId)}/default`,
      { method: "PUT" }
    ),

  clearDefaultSavedView: (organizationId: string, viewId: string) =>
    apiFetch<null>(
      `${workspacePath(organizationId)}/saved-views/${encodeURIComponent(viewId)}/default`,
      { method: "DELETE" }
    ),

  listNotifications: (
    organizationId: string,
    query: {
      category?: NotificationCategory | "all";
      state?: NotificationReadState;
      cursor?: string | null;
      limit?: number;
    } = {}
  ) =>
    apiFetch<NotificationList>(
      `${workspacePath(organizationId)}/notifications${queryString({
        category: query.category === "all" ? undefined : query.category,
        state: query.state,
        cursor: query.cursor ?? undefined,
        limit: query.limit
      })}`
    ),

  getUnreadNotificationCount: (organizationId: string) =>
    apiFetch<{ count: number }>(
      `${workspacePath(organizationId)}/notifications/unread-count`
    ),

  markNotificationRead: (organizationId: string, notificationId: string) =>
    apiFetch<NotificationReadResult>(
      `${workspacePath(organizationId)}/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: "PATCH" }
    ),

  markAllNotificationsRead: (organizationId: string) =>
    apiFetch<NotificationReadAllResult>(
      `${workspacePath(organizationId)}/notifications/read-all`,
      { method: "POST" }
    ),

  dismissNotification: (organizationId: string, notificationId: string) =>
    apiFetch<NotificationDismissResult>(
      `${workspacePath(organizationId)}/notifications/${encodeURIComponent(notificationId)}`,
      { method: "DELETE" }
    ),

  getNotificationPreferences: (organizationId: string) =>
    apiFetch<NotificationPreferences>(
      `${workspacePath(organizationId)}/notifications/preferences`
    ),

  updateNotificationPreference: (
    organizationId: string,
    input: { category: NotificationCategory; enabled: boolean }
  ) =>
    apiFetch<NotificationPreference>(
      `${workspacePath(organizationId)}/notifications/preferences`,
      { method: "PATCH", body: input }
    )
};
