import { Prisma, prisma } from "@backtrack/database";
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
  type ActionRequestInput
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
const ensurePermissions = async (repository: {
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
  options: { undoOfActionId?: string; allowStateMismatch?: boolean } = {}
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
          undoOfActionId: options.undoOfActionId ?? null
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
