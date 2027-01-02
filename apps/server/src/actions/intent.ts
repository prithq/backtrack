import type { AccessTransaction } from "../repository-access.js";
import {
  Prisma,
  type GitHubActionTargetType,
  type GitHubActionType
} from "@backtrack/database";
import { OUTBOX_EVENT_TYPES } from "@backtrack/github";

/**
 * The single durable action-intent writer.
 *
 * Both human HTTP requests and policy execution use this function. It creates
 * the MaintenanceAction and its OutboxEvent in the caller's transaction. It
 * never performs authorization or GitHub calls; callers must validate first.
 */
export interface ActionIntentInput {
  organizationId: string;
  repositoryId: string;
  actorUserId: string;
  action: GitHubActionType;
  targetType: GitHubActionTargetType;
  targetIssueId: string;
  targetNumber: number;
  targetTitle: string;
  targetHtmlUrl: string;
  targetStateAtRequest: string;
  idempotencyKey: string;
  requestPayload: Record<string, unknown>;
  expectedState: string | null;
  expectedUpdatedAt: Date | null;
  reversible: boolean;
  undoOfActionId?: string | null;
  batch?: {
    id: string;
    requestedCount: number;
    skippedCount: number;
  };
}

export const ACTION_INTENT_INCLUDE = {
  actor: { select: { id: true, name: true } },
  repository: { select: { name: true, fullName: true } }
} as const;

export type ActionIntentRow = Prisma.MaintenanceActionGetPayload<{
  include: typeof ACTION_INTENT_INCLUDE;
}>;

export const persistActionIntent = async (
  tx: AccessTransaction,
  input: ActionIntentInput
): Promise<ActionIntentRow> => {
  const action = await tx.maintenanceAction.create({
    data: {
      organizationId: input.organizationId,
      repositoryId: input.repositoryId,
      actorUserId: input.actorUserId,
      action: input.action,
      targetType: input.targetType,
      targetIssueId: input.targetIssueId,
      targetNumber: input.targetNumber,
      targetTitle: input.targetTitle,
      targetHtmlUrl: input.targetHtmlUrl,
      targetStateAtRequest: input.targetStateAtRequest,
      idempotencyKey: input.idempotencyKey,
      requestPayload: input.requestPayload as Prisma.InputJsonValue,
      expectedState: input.expectedState,
      expectedUpdatedAt: input.expectedUpdatedAt,
      reversible: input.reversible,
      undoOfActionId: input.undoOfActionId ?? null,
      batchId: input.batch?.id ?? null,
      batchRequestedCount: input.batch?.requestedCount ?? null,
      batchSkippedCount: input.batch?.skippedCount ?? null
    },
    include: ACTION_INTENT_INCLUDE
  });

  await tx.outboxEvent.create({
    data: {
      eventType: OUTBOX_EVENT_TYPES.requestAction,
      dedupeKey: `action:${action.id}`,
      payload: { actionId: action.id },
      status: "PENDING",
      availableAt: new Date()
    }
  });

  return action;
};

/** Normalized action parameters; no tokens, secrets, or raw GitHub payloads. */
export const actionRequestPayload = (input: {
  action: string;
  login?: string;
  label?: string;
}): Record<string, unknown> => ({
  ...(input.action === "issue.assign" || input.action === "issue.unassign"
    ? { login: input.login }
    : {}),
  ...(input.action === "issue.add_label" || input.action === "issue.remove_label"
    ? { label: input.label }
    : {})
});
