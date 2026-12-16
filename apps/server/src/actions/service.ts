import { createHash } from "node:crypto";

import { prisma } from "../repository-access.js";
import { Prisma } from "@backtrack/database";
import type { Request } from "express";
import { logger } from "@backtrack/logger";
import {
  actionTargetType,
  actionsForPermissions,
  isGitHubAppConfigured,
  OUTBOX_EVENT_TYPES,
  reversalFor,
  type ActionCode,
  type InstallationPermissions
} from "@backtrack/github";
import { z } from "zod";

import { ApiError } from "../errors.js";
import { fetchInstallationDetails } from "../github/app.js";
import { requireMembership } from "../auth/workspace.js";
import { parseInput } from "../http/validate.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import {
  ACTION_LABELS,
  ACTION_TO_DB,
  DB_TO_ACTION,
  DB_TO_TARGET,
  STATUS_TO_DTO,
  TARGET_TO_DB,
  describeExpectedResult,
  expectedStateFor,
  validateAction,
  type ActionCapabilitiesDto,
  type ActionDto,
  type LocalTargetState
} from "./policy.js";
import {
  actionQuerySchema,
  actionRequestSchema,
  bulkActionRequestSchema,
  workspaceActionQuerySchema,
  type ActionRequestInput,
  type BulkActionRequestInput
} from "./schemas.js";

/**
 * Safe action service.
 *
 * A request only validates, records, and enqueues durable intent. The HTTP
 * request never calls GitHub. The worker performs the external write, records
 * the outcome, and leaves an audit row behind.
 */

const PERMISSIONS_TTL_MS = 5 * 60 * 1_000;
const ACTIONS_PER_MINUTE = 30;
const STALE_RUNNING_MS = 2 * 60 * 1_000;

export const ACTIONS_PER_MINUTE_LIMIT = ACTIONS_PER_MINUTE;

type ActionRow = Prisma.MaintenanceActionGetPayload<{
  include: {
    actor: { select: { id: true; name: true } };
    repository: { select: { name: true; fullName: true } };
  };
}>;

const ACTOR_INCLUDE = {
  actor: { select: { id: true, name: true } },
  repository: { select: { name: true, fullName: true } }
} as const;

const permissionsFrom = (value: unknown): InstallationPermissions | null => {
  if (typeof value !== "object" || value === null) return null;

  const permissions: InstallationPermissions = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") permissions[key] = entry;
  }

  return Object.keys(permissions).length > 0 ? permissions : null;
};

const targetState = (issue: {
  state: string;
  pullRequest: { state: string; merged: boolean } | null;
}): LocalTargetState => {
  if (issue.pullRequest?.merged) return "merged";
  return issue.state === "CLOSED" ? "closed" : "open";
};

const requestPayloadDto = (value: unknown): { login?: string; label?: string } => {
  if (typeof value !== "object" || value === null) return {};
  const record = value as Record<string, unknown>;
  return {
    ...(typeof record.login === "string" ? { login: record.login } : {}),
    ...(typeof record.label === "string" ? { label: record.label } : {})
  };
};

const resultDto = (value: unknown): ActionDto["result"] => {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  return {
    ...(record.state === "open" || record.state === "closed"
      ? { state: record.state }
      : {}),
    ...(typeof record.login === "string" ? { login: record.login } : {}),
    ...(typeof record.label === "string" ? { label: record.label } : {}),
    ...(typeof record.noop === "boolean" ? { noop: record.noop } : {})
  };
};

const toActionDto = (
  row: ActionRow,
  undoneByActionId: string | null
): ActionDto => {
  const action = DB_TO_ACTION[row.action];
  const request = requestPayloadDto(row.requestPayload);

  return {
    id: row.id,
    status: STATUS_TO_DTO[row.status],
    action,
    label: ACTION_LABELS[action],
    targetType: DB_TO_TARGET[row.targetType],
    repository: {
      id: row.repositoryId,
      name: row.repository?.name ?? "",
      fullName: row.repository?.fullName ?? ""
    },
    target: {
      issueId: row.targetIssueId,
      number: row.targetNumber,
      title: row.targetTitle,
      htmlUrl: row.targetHtmlUrl,
      stateAtRequest: row.targetStateAtRequest as LocalTargetState
    },
    actor: { id: row.actor.id, name: row.actor.name },
    request,
    expectedState: row.expectedState,
    expectedUpdatedAt: row.expectedUpdatedAt?.toISOString() ?? null,
    result: resultDto(row.resultPayload),
    error:
      row.errorCode && row.errorMessage
        ? { code: row.errorCode, message: row.errorMessage }
        : null,
    reversible: row.reversible,
    undoOfActionId: row.undoOfActionId,
    undoneByActionId,
    undoAvailable:
      row.status === "SUCCEEDED" &&
      row.reversible &&
      undoneByActionId === null,
    batchId: row.batchId,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString()
  };
};

const loadRepositoryForActions = async (
  request: Request,
  organizationId: string,
  repositoryId: string
) => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, organizationId },
    select: {
      id: true,
      name: true,
      fullName: true,
      ownerLogin: true,
      availability: true,
      isArchived: true,
      isActive: true,
      installationId: true,
      installation: {
        select: {
          id: true,
          githubInstallationId: true,
          status: true,
          deletedAt: true,
          permissions: true,
          permissionsUpdatedAt: true
        }
      }
    }
  });

  if (!repository) {
    throw new ApiError(404, "NOT_FOUND", "Repository not found");
  }

  return { context, repository };
};

/**
 * Refreshes permissions from GitHub when they are missing or older than five
 * minutes. If GitHub is unavailable, the stored value is retained; the caller
 * then decides whether it is safe to enable writes.
 */
export const ensurePermissions = async (repository: {
  installation: {
    githubInstallationId: bigint;
    permissions: unknown;
    permissionsUpdatedAt: Date | null;
  };
}): Promise<{
  permissions: InstallationPermissions | null;
  updatedAt: Date | null;
  stale: boolean;
}> => {
  const existing = permissionsFrom(repository.installation.permissions);
  const updatedAt = repository.installation.permissionsUpdatedAt;
  const stale =
    !updatedAt || Date.now() - updatedAt.getTime() > PERMISSIONS_TTL_MS;

  if (!stale && existing) {
    return { permissions: existing, updatedAt, stale: false };
  }

  if (!isGitHubAppConfigured()) {
    return { permissions: existing, updatedAt, stale: true };
  }

  try {
    const details = await fetchInstallationDetails(
      Number(repository.installation.githubInstallationId)
    );

    if (!details) {
      return { permissions: existing, updatedAt, stale: true };
    }

    await prisma.gitHubInstallation.updateMany({
      where: { githubInstallationId: repository.installation.githubInstallationId },
      data: {
        permissions: details.permissions,
        permissionsUpdatedAt: new Date()
      }
    });

    return {
      permissions: details.permissions,
      updatedAt: new Date(),
      stale: false
    };
  } catch (error) {
    logger.warn(
      {
        err: { message: error instanceof Error ? error.message : "unknown" },
        githubInstallationId:
          repository.installation.githubInstallationId.toString()
      },
      "Could not refresh GitHub installation permissions"
    );
    return { permissions: existing, updatedAt, stale: true };
  }
};

const repositoryUnavailableReason = (repository: {
  availability: string;
  isArchived: boolean;
  installation: { status: string; deletedAt: Date | null };
}): string | null => {
  if (repository.installation.deletedAt || repository.installation.status === "DELETED") {
    return "The GitHub App installation has been removed.";
  }
  if (repository.installation.status !== "ACTIVE") {
    return "The GitHub App installation is suspended.";
  }
  if (repository.availability !== "AVAILABLE") {
    return "The repository is no longer available through its installation.";
  }
  if (repository.isArchived) {
    return "The repository is archived on GitHub.";
  }
  return null;
};

export const buildActionCapabilities = (
  repository: {
    id: string;
    name: string;
    fullName: string;
    availability: string;
    isArchived: boolean;
    installation: {
      status: string;
      deletedAt: Date | null;
      permissionsUpdatedAt: Date | null;
    };
  },
  permissions: { permissions: InstallationPermissions | null; updatedAt: Date | null; stale: boolean }
): ActionCapabilitiesDto => {
  const blocked = repositoryUnavailableReason(repository);
  const caps = actionsForPermissions(permissions.permissions);

  return {
    repository: {
      id: repository.id,
      name: repository.name,
      fullName: repository.fullName
    },
    installation: {
      status: repository.installation.status,
      permissionsKnown: Boolean(permissions.permissions),
      permissionsStale: permissions.stale,
      permissionsUpdatedAt: permissions.updatedAt?.toISOString() ?? null,
      permissions: permissions.permissions ?? {}
    },
    requiredPermission: "issues: write",
    actions: caps.map((capability) => {
      const reason = blocked ?? capability.reason;
      return {
        action: capability.action,
        label: ACTION_LABELS[capability.action],
        available: capability.available && blocked === null,
        reason,
        reversible: reversalFor(capability.action) !== null
      };
    })
  };
};

export const getActionCapabilities = async (
  request: Request,
  organizationId: string,
  repositoryId: string
): Promise<ActionCapabilitiesDto> => {
  const { repository } = await loadRepositoryForActions(
    request,
    organizationId,
    repositoryId
  );
  const permissions = await ensurePermissions(repository);
  return buildActionCapabilities(repository, permissions);
};

const actionTarget = async (
  organizationId: string,
  repositoryId: string,
  number: number
) => {
  const issue = await prisma.issue.findFirst({
    where: { organizationId, repositoryId, number },
    select: {
      id: true,
      number: true,
      title: true,
      htmlUrl: true,
      state: true,
      remoteUpdatedAt: true,
      pullRequest: { select: { state: true, merged: true } }
    }
  });

  if (!issue) {
    throw new ApiError(404, "NOT_FOUND", "Issue or pull request not found");
  }

  return issue;
};

const existingByKey = async (organizationId: string, idempotencyKey: string) =>
  prisma.maintenanceAction.findUnique({
    where: { organizationId_idempotencyKey: { organizationId, idempotencyKey } },
    include: ACTOR_INCLUDE
  });

const isSameRequest = (row: ActionRow, input: ActionRequestInput): boolean => {
  if (row.action !== ACTION_TO_DB[input.action]) return false;
  if (row.targetNumber !== input.number) return false;
  if (row.targetType !== TARGET_TO_DB[input.targetType]) return false;
  const request = requestPayloadDto(row.requestPayload);
  if ("login" in input && request.login !== input.login) return false;
  if ("label" in input && request.label !== input.label) return false;
  return true;
};

const undoFor = async (actionIds: string[]) => {
  if (actionIds.length === 0) return new Map<string, string>();
  const rows = await prisma.maintenanceAction.findMany({
    where: { undoOfActionId: { in: actionIds } },
    select: { id: true, undoOfActionId: true, status: true }
  });
  const map = new Map<string, string>();
  for (const row of rows) {
    if (row.undoOfActionId && row.status !== "FAILED") {
      map.set(row.undoOfActionId, row.id);
    }
  }
  return map;
};

const assertRateLimit = async (organizationId: string, actorUserId: string) => {
  const count = await prisma.maintenanceAction.count({
    where: {
      organizationId,
      actorUserId,
      createdAt: { gte: new Date(Date.now() - 60_000) }
    }
  });

  if (count >= ACTIONS_PER_MINUTE) {
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many actions. Wait a minute before trying again."
    );
  }
};

export interface CreateActionResult {
  action: ActionDto;
  replayed: boolean;
}

export const createAction = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  idempotencyKey: string,
  input: ActionRequestInput,
  options: {
    undoOfActionId?: string;
    allowStateMismatch?: boolean;
    batch?: { id: string; requestedCount: number; skippedCount: number };
  } = {}
): Promise<CreateActionResult> => {
  const { context, repository } = await loadRepositoryForActions(
    request,
    organizationId,
    repositoryId
  );

  const existing = await existingByKey(organizationId, idempotencyKey);
  if (existing) {
    if (!isSameRequest(existing, input)) {
      throw new ApiError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This Idempotency-Key was already used for a different action."
      );
    }
    const undone = await undoFor([existing.id]);
    return {
      action: toActionDto(existing, undone.get(existing.id) ?? null),
      replayed: true
    };
  }

  const blocked = repositoryUnavailableReason(repository);
  if (blocked) {
    throw new ApiError(409, "TARGET_UNAVAILABLE", blocked);
  }

  const target = await actionTarget(organizationId, repositoryId, input.number);
  const state = targetState(target);
  const isPullRequest = Boolean(target.pullRequest);

  const validation = validateAction({
    ...input,
    currentState: state,
    currentUpdatedAt: target.remoteUpdatedAt.toISOString(),
    isPullRequest
  });

  if (validation === "TARGET_TYPE_MISMATCH") {
    throw new ApiError(409, "VALIDATION_ERROR", "The target type does not match the conversation.");
  }
  if (validation === "INVALID_STATE" && !options.allowStateMismatch) {
    throw new ApiError(409, "STALE_STATE", "The current state does not allow this action.");
  }
  if (validation === "STALE_STATE") {
    throw new ApiError(409, "STALE_STATE", "The conversation changed since this view loaded. Refresh and try again.");
  }
  if (validation === "MISSING_PAYLOAD") {
    throw new ApiError(400, "VALIDATION_ERROR", "The action is missing a required login or label.");
  }

  const permissions = await ensurePermissions(repository);

  if (!permissions.permissions) {
    throw new ApiError(
      409,
      "GITHUB_PERMISSION_MISSING",
      "GitHub installation permissions are not known yet. Refresh capabilities and try again."
    );
  }

  if (permissions.permissions.issues !== "write") {
    throw new ApiError(
      409,
      "GITHUB_PERMISSION_MISSING",
      "The GitHub App needs issues: write before Backtrack can perform this action."
    );
  }

  await assertRateLimit(organizationId, context.user.id);

  const requestPayload = {
    ...(input.action === "issue.assign" || input.action === "issue.unassign"
      ? { login: input.login }
      : {}),
    ...(input.action === "issue.add_label" || input.action === "issue.remove_label"
      ? { label: input.label }
      : {})
  };

  let created: ActionRow;

  try {
    created = await prisma.$transaction(async (tx) => {
      const row = await tx.maintenanceAction.create({
        data: {
          organizationId,
          repositoryId,
          actorUserId: context.user.id,
          action: ACTION_TO_DB[input.action],
          targetType: TARGET_TO_DB[input.targetType],
          targetIssueId: target.id,
          targetNumber: target.number,
          targetTitle: target.title,
          targetHtmlUrl: target.htmlUrl,
          targetStateAtRequest: state,
          idempotencyKey,
          requestPayload: requestPayload as Prisma.InputJsonValue,
          expectedState:
            "expectedState" in input ? (input.expectedState ?? null) : null,
          expectedUpdatedAt: input.expectedUpdatedAt
            ? new Date(input.expectedUpdatedAt)
            : target.remoteUpdatedAt,
          reversible: reversalFor(input.action) !== null,
          undoOfActionId: options.undoOfActionId ?? null,
          batchId: options.batch?.id ?? null,
          batchRequestedCount: options.batch?.requestedCount ?? null,
          batchSkippedCount: options.batch?.skippedCount ?? null
        },
        include: ACTOR_INCLUDE
      });

      await tx.outboxEvent.create({
        data: {
          eventType: OUTBOX_EVENT_TYPES.requestAction,
          dedupeKey: `action:${row.id}`,
          payload: { actionId: row.id },
          status: "PENDING",
          availableAt: new Date()
        }
      });

      return row;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await existingByKey(organizationId, idempotencyKey);
      if (winner && isSameRequest(winner, input)) {
        const undone = await undoFor([winner.id]);
        return {
          action: toActionDto(winner, undone.get(winner.id) ?? null),
          replayed: true
        };
      }
      throw new ApiError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This Idempotency-Key was already used for a different action."
      );
    }
    throw error;
  }

  return { action: toActionDto(created, null), replayed: false };
};

const actionRowsFor = async (
  organizationId: string,
  repositoryId: string,
  query: z.infer<typeof actionQuerySchema>
) => {
  const rows = await prisma.maintenanceAction.findMany({
    where: {
      organizationId,
      repositoryId,
      ...(query.number ? { targetNumber: query.number } : {})
    },
    orderBy: { createdAt: "desc" },
    skip: query.offset,
    take: query.limit + 1,
    include: ACTOR_INCLUDE
  });

  const page = rows.slice(0, query.limit);
  const undone = await undoFor(page.map((row) => row.id));

  return {
    items: page.map((row) => toActionDto(row, undone.get(row.id) ?? null)),
    hasMore: rows.length > query.limit
  };
};

export const listActions = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
) => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  const query = parseInput(actionQuerySchema, rawQuery);
  return actionRowsFor(organizationId, repositoryId, query);
};

export const getAction = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  actionId: string
): Promise<ActionDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const row = await prisma.maintenanceAction.findFirst({
    where: { id: actionId, organizationId, repositoryId },
    include: ACTOR_INCLUDE
  });

  if (!row) throw new ApiError(404, "NOT_FOUND", "Action not found");

  const undone = await undoFor([row.id]);
  return toActionDto(row, undone.get(row.id) ?? null);
};

export const undoAction = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  actionId: string,
  idempotencyKey: string
): Promise<CreateActionResult> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const original = await prisma.maintenanceAction.findFirst({
    where: { id: actionId, organizationId, repositoryId },
    include: ACTOR_INCLUDE
  });

  if (!original) throw new ApiError(404, "NOT_FOUND", "Action not found");

  if (original.status !== "SUCCEEDED") {
    throw new ApiError(409, "ACTION_NOT_UNDOABLE", "Only a succeeded action can be undone.");
  }

  if (!original.reversible) {
    throw new ApiError(409, "ACTION_NOT_UNDOABLE", "This action has no safe reversal.");
  }

  const existingUndo = await prisma.maintenanceAction.findFirst({
    where: {
      undoOfActionId: original.id,
      status: { in: ["PENDING", "RUNNING", "SUCCEEDED"] }
    },
    select: { id: true }
  });

  if (existingUndo) {
    throw new ApiError(409, "ACTION_NOT_UNDOABLE", "This action has already been undone.");
  }

  const action = DB_TO_ACTION[original.action];
  const reversal = reversalFor(action);

  if (!reversal) {
    throw new ApiError(409, "ACTION_NOT_UNDOABLE", "This action has no safe reversal.");
  }

  const payload = requestPayloadDto(original.requestPayload);
  const base = {
    action: reversal,
    targetType: actionTargetType(reversal),
    number: original.targetNumber
  };

  const input = actionRequestSchema.parse({
    ...base,
    ...(payload.login ? { login: payload.login } : {}),
    ...(payload.label ? { label: payload.label } : {})
  }) as ActionRequestInput;

  return createAction(
    request,
    organizationId,
    repositoryId,
    idempotencyKey,
    input,
    { undoOfActionId: original.id, allowStateMismatch: true }
  );
};

export interface WorkspaceActionList {
  items: ActionDto[];
  hasMore: boolean;
  total: number;
}

const STATUS_TO_DB = {
  pending: "PENDING",
  running: "RUNNING",
  succeeded: "SUCCEEDED",
  failed: "FAILED"
} as const;

/**
 * Workspace-wide audit list. One query for actions, one for reversal links; no
 * per-row repository or issue lookups because target and repository snapshots
 * live on the action row.
 */
export const listWorkspaceActions = async (
  request: Request,
  organizationId: string,
  rawQuery: unknown
): Promise<WorkspaceActionList> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  const query = parseInput(workspaceActionQuerySchema, rawQuery);

  const where = {
    organizationId,
    ...(query.repositoryId ? { repositoryId: query.repositoryId } : {}),
    ...(query.batchId ? { batchId: query.batchId } : {}),
    ...(query.targetNumber ? { targetNumber: query.targetNumber } : {}),
    ...(query.status ? { status: STATUS_TO_DB[query.status] } : {}),
    ...(query.action ? { action: ACTION_TO_DB[query.action] } : {}),
    ...(query.targetType
      ? {
          targetType:
            query.targetType === "issue" ? ("ISSUE" as const) : ("PULL_REQUEST" as const)
        }
      : {}),
    ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
    ...(query.createdFrom || query.createdTo
      ? {
          createdAt: {
            ...(query.createdFrom ? { gte: new Date(query.createdFrom) } : {}),
            ...(query.createdTo ? { lte: new Date(query.createdTo) } : {})
          }
        }
      : {})
  };

  const [rows, total] = await Promise.all([
    prisma.maintenanceAction.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: query.offset,
      take: query.limit + 1,
      include: ACTOR_INCLUDE
    }),
    prisma.maintenanceAction.count({ where })
  ]);

  const page = rows.slice(0, query.limit);
  const undone = await undoFor(page.map((row) => row.id));

  return {
    items: page.map((row) => toActionDto(row, undone.get(row.id) ?? null)),
    hasMore: rows.length > query.limit,
    total
  };
};

export const getWorkspaceAction = async (
  request: Request,
  organizationId: string,
  actionId: string
): Promise<ActionDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const row = await prisma.maintenanceAction.findFirst({
    where: { id: actionId, organizationId },
    include: ACTOR_INCLUDE
  });

  if (!row) throw new ApiError(404, "NOT_FOUND", "Action not found");

  const undone = await undoFor([row.id]);
  return toActionDto(row, undone.get(row.id) ?? null);
};

export const undoWorkspaceAction = async (
  request: Request,
  organizationId: string,
  actionId: string,
  idempotencyKey: string
): Promise<CreateActionResult> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const row = await prisma.maintenanceAction.findFirst({
    where: { id: actionId, organizationId },
    select: { repositoryId: true }
  });

  if (!row) throw new ApiError(404, "NOT_FOUND", "Action not found");

  return undoAction(
    request,
    organizationId,
    row.repositoryId,
    actionId,
    idempotencyKey
  );
};

export type BulkItemStatus = "eligible" | "skipped" | "queued" | "replayed";

export interface BulkAssessmentItem {
  number: number;
  status: "eligible" | "skipped";
  reason: string | null;
  currentState: LocalTargetState | null;
}

export interface BulkPreview {
  action: BulkActionRequestInput["action"];
  items: BulkAssessmentItem[];
  summary: {
    eligible: number;
    skipped: number;
    rateLimitRemaining: number;
  };
}

interface BulkContext {
  context: ReturnType<typeof getAuthContext>;
  repository: Awaited<ReturnType<typeof loadRepositoryForActions>>["repository"];
  permissions: Awaited<ReturnType<typeof ensurePermissions>>;
  assessments: BulkAssessmentItem[];
  targets: Map<
    number,
    { id: string; state: LocalTargetState; updatedAt: Date; isPull: boolean }
  >;
}

const assessBulk = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  input: BulkActionRequestInput
): Promise<BulkContext> => {
  const { context, repository } = await loadRepositoryForActions(
    request,
    organizationId,
    repositoryId
  );

  const blocked = repositoryUnavailableReason(repository);
  if (blocked) {
    throw new ApiError(409, "TARGET_UNAVAILABLE", blocked);
  }

  const permissions = await ensurePermissions(repository);
  const numbers = input.targets.map((target) => target.number);

  const issues = await prisma.issue.findMany({
    where: { organizationId, repositoryId, number: { in: numbers } },
    select: {
      id: true,
      number: true,
      state: true,
      remoteUpdatedAt: true,
      pullRequest: { select: { state: true, merged: true } }
    }
  });

  const byNumber = new Map(issues.map((issue) => [issue.number, issue]));
  const targets = new Map<
    number,
    { id: string; state: LocalTargetState; updatedAt: Date; isPull: boolean }
  >();
  const assessments: BulkAssessmentItem[] = [];

  for (const target of input.targets) {
    const issue = byNumber.get(target.number);

    if (!issue) {
      assessments.push({
        number: target.number,
        status: "skipped",
        reason: "Issue not found in this repository.",
        currentState: null
      });
      continue;
    }

    const state = targetState(issue);
    const isPull = Boolean(issue.pullRequest);

    if (isPull) {
      assessments.push({
        number: target.number,
        status: "skipped",
        reason: "Bulk actions only apply to issues, not pull requests.",
        currentState: state
      });
      continue;
    }

    const failure = validateAction({
      action: input.action,
      targetType: "issue",
      number: target.number,
      login: "login" in input ? input.login : undefined,
      label: "label" in input ? input.label : undefined,
      expectedState: target.expectedState,
      expectedUpdatedAt: target.expectedUpdatedAt,
      currentState: state,
      currentUpdatedAt: issue.remoteUpdatedAt.toISOString(),
      isPullRequest: false
    });

    if (failure) {
      assessments.push({
        number: target.number,
        status: "skipped",
        reason:
          failure === "INVALID_STATE"
            ? "The current state does not allow this action."
            : failure === "STALE_STATE"
              ? "The conversation changed since this view loaded."
              : "The action is not valid for this conversation.",
        currentState: state
      });
      continue;
    }

    targets.set(target.number, {
      id: issue.id,
      state,
      updatedAt: issue.remoteUpdatedAt,
      isPull: false
    });
    assessments.push({
      number: target.number,
      status: "eligible",
      reason: null,
      currentState: state
    });
  }

  return { context, repository, permissions, assessments, targets };
};

const bulkBudget = async (organizationId: string, actorUserId: string) => {
  const count = await prisma.maintenanceAction.count({
    where: {
      organizationId,
      actorUserId,
      createdAt: { gte: new Date(Date.now() - 60_000) }
    }
  });
  return Math.max(0, ACTIONS_PER_MINUTE - count);
};

export const previewBulkActions = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawInput: unknown
): Promise<BulkPreview> => {
  const input = parseInput(
    bulkActionRequestSchema,
    rawInput
  ) as BulkActionRequestInput;
  const bulk = await assessBulk(request, organizationId, repositoryId, input);
  const eligible = bulk.assessments.filter((item) => item.status === "eligible").length;

  if (
    !bulk.permissions.permissions ||
    bulk.permissions.permissions.issues !== "write"
  ) {
    return {
      action: input.action,
      items: bulk.assessments.map((item) => ({
        ...item,
        status: "skipped" as const,
        reason:
          "The GitHub App needs issues: write before Backtrack can perform this action."
      })),
      summary: {
        eligible: 0,
        skipped: bulk.assessments.length,
        rateLimitRemaining: await bulkBudget(organizationId, bulk.context.user.id)
      }
    };
  }

  return {
    action: input.action,
    items: bulk.assessments,
    summary: {
      eligible,
      skipped: bulk.assessments.length - eligible,
      rateLimitRemaining: await bulkBudget(organizationId, bulk.context.user.id)
    }
  };
};

export interface BulkActionResultItem {
  number: number;
  status: "queued" | "replayed" | "skipped";
  actionId: string | null;
  action: ActionDto | null;
  reason: string | null;
}

export interface BulkActionResult {
  action: BulkActionRequestInput["action"];
  items: BulkActionResultItem[];
  summary: { queued: number; replayed: number; skipped: number };
}

export const createBulkActions = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  idempotencyKey: string,
  rawInput: unknown
): Promise<BulkActionResult> => {
  const input = parseInput(
    bulkActionRequestSchema,
    rawInput
  ) as BulkActionRequestInput;
  const bulk = await assessBulk(request, organizationId, repositoryId, input);

  if (
    !bulk.permissions.permissions ||
    bulk.permissions.permissions.issues !== "write"
  ) {
    throw new ApiError(
      409,
      "GITHUB_PERMISSION_MISSING",
      "The GitHub App needs issues: write before Backtrack can perform this action."
    );
  }

  const eligible = bulk.assessments.filter((item) => item.status === "eligible");
  const remaining = await bulkBudget(organizationId, bulk.context.user.id);

  if (eligible.length > remaining) {
    throw new ApiError(
      429,
      "RATE_LIMITED",
      `Only ${remaining} actions remain in this minute. Reduce the selection and try again.`
    );
  }

  const results: BulkActionResultItem[] = [];
  const batchId = `batch_${createHash("sha256")
    .update(`${organizationId}:${idempotencyKey}`)
    .digest("hex")
    .slice(0, 32)}`;

  for (const assessment of bulk.assessments) {
    if (assessment.status === "skipped") {
      results.push({
        number: assessment.number,
        status: "skipped",
        actionId: null,
        action: null,
        reason: assessment.reason
      });
      continue;
    }

    const target = bulk.targets.get(assessment.number);
    if (!target) {
      results.push({
        number: assessment.number,
        status: "skipped",
        actionId: null,
        action: null,
        reason: "Issue not found."
      });
      continue;
    }

    const targetKey = `${idempotencyKey.slice(0, 110)}:${assessment.number}`;

    try {
      const created = await createAction(
        request,
        organizationId,
        repositoryId,
        targetKey,
        {
          action: input.action,
          targetType: "issue",
          number: assessment.number,
          ...( "login" in input ? { login: input.login } : {}),
          ...( "label" in input ? { label: input.label } : {}),
          expectedState: target.state,
          expectedUpdatedAt: target.updatedAt.toISOString()
        } as ActionRequestInput,
        {
          batch: {
            id: batchId,
            requestedCount: input.targets.length,
            skippedCount: 0
          }
        }
      );

      results.push({
        number: assessment.number,
        status: created.replayed ? "replayed" : "queued",
        actionId: created.action.id,
        action: created.action,
        reason: null
      });
    } catch (error) {
      results.push({
        number: assessment.number,
        status: "skipped",
        actionId: null,
        action: null,
        reason:
          error instanceof ApiError
            ? error.message
            : "The action could not be queued."
      });
    }
  }

  const skipped = results.filter((item) => item.status === "skipped").length;

  // The batch summary reads the requested count from the action rows. Keep the
  // skipped count in step with the final result, including failures that only
  // surfaced while queuing.
  await prisma.maintenanceAction.updateMany({
    where: { organizationId, batchId },
    data: { batchSkippedCount: skipped }
  });

  return {
    action: input.action,
    items: results,
    summary: {
      queued: results.filter((item) => item.status === "queued").length,
      replayed: results.filter((item) => item.status === "replayed").length,
      skipped
    }
  };
};

/** Used by the confirmation UI text and tests. */
export const expectedResultText = (
  action: ActionCode,
  request: ActionRequestInput
): string =>
  describeExpectedResult(action, {
    login: "login" in request ? request.login : undefined,
    label: "label" in request ? request.label : undefined
  });

export const expectedStateForAction = expectedStateFor;
export { STALE_RUNNING_MS, PERMISSIONS_TTL_MS };
