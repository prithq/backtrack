import { isDeepStrictEqual } from "node:util";
import { prisma } from "../repository-access.js";
import { validatePolicyRecommendation } from "./evidence.js";
import { Prisma } from "@backtrack/database";

import { persistActionIntent } from "../actions/intent.js";
import { ApiError } from "../errors.js";
import { STAGE12_AUTOMATION_ACTION_CODES } from "./actions.js";
import {
  actionIdempotencyKey,
  automationDedupeKey,
  executionActiveLockKey
} from "../policy/signature.js";
import { APPROVAL_TTL_MINUTES } from "./validation.js";
import type {
  PolicyExecutionCreationInput,
  PolicyExecutionCreationResult
} from "./types.js";

type ExecutionRow = Prisma.PolicyExecutionGetPayload<{
  include: {
    maintenanceAction: {
      select: {
        id: true;
        status: true;
        action: true;
        targetNumber: true;
      };
    };
  };
}>;

const toResult = (
  row: ExecutionRow,
  replayed: boolean
): PolicyExecutionCreationResult => ({
  execution: {
    id: row.id,
    status: row.status,
    activeLockKey: row.activeLockKey,
    maintenanceActionId: row.maintenanceActionId,
    mode: row.mode,
    createdAt: row.createdAt.toISOString()
  },
  action: row.maintenanceAction
    ? {
        id: row.maintenanceAction.id,
        status: row.maintenanceAction.status,
        action: row.maintenanceAction.action,
        targetNumber: row.maintenanceAction.targetNumber
      }
    : null,
  replayed
});

const executionInclude = {
  maintenanceAction: {
    select: {
      id: true,
      status: true,
      action: true,
      targetNumber: true
    }
  }
} as const;

/**
 * Creates the PolicyExecution, MaintenanceAction, and OutboxEvent in one
 * transaction. The action/outbox writer is the same core used by human HTTP
 * requests. No caller may create a PolicyExecution without its action/outbox.
 */
export const createPolicyExecution = async (
  input: PolicyExecutionCreationInput
): Promise<PolicyExecutionCreationResult> => {
  const { validation, safety, mode, actorUserId, idempotencyKey, now } = input;

  if (!validation.valid || !validation.action || !validation.ruleResult) {
    throw new ApiError(
      409,
      "CONFLICT",
      "The recommendation is not valid for execution. Re-evaluate before approving."
    );
  }
  if (safety.eligibility === "blocked") {
    throw new ApiError(
      409,
      "CONFLICT",
      safety.blockedReasons[0] ?? "The action is blocked by current safety checks."
    );
  }
  if (mode === "AUTOMATED") {
    // The allowlist is enforced here as well as in the safety decision layer so
    // a caller cannot persist an automated execution for a non-allowlisted
    // action by supplying a forged safety result.
    if (
      !STAGE12_AUTOMATION_ACTION_CODES.includes(
        validation.action.action as (typeof STAGE12_AUTOMATION_ACTION_CODES)[number]
      )
    ) {
      throw new ApiError(
        409,
        "CONFLICT",
        "This action is not on the Stage 12 automation allowlist."
      );
    }
    if (!safety.automatic) {
      throw new ApiError(
        409,
        "CONFLICT",
        "This action is not eligible for automated execution."
      );
    }
    if (validation.ruleResult.configuredTrust !== "act_with_undo") {
      throw new ApiError(
        409,
        "CONFLICT",
        "Automated execution requires act_with_undo. Act is unsupported."
      );
    }
  }

  const activeLockKey = executionActiveLockKey({
    repositoryId: validation.repositoryId,
    issueId: validation.issueId,
    action: validation.action.action
  });
  const dedupeKey =
    mode === "AUTOMATED"
      ? automationDedupeKey({
          evaluationId: validation.evaluationId,
          ruleId: validation.ruleId,
          actionFingerprint: validation.actionFingerprint ?? ""
        })
      : null;

  if (input.dedupeKey != null && input.dedupeKey !== dedupeKey) {
    throw new ApiError(
      409,
      "CONFLICT",
      "Automated execution requires a deterministic dedupe key."
    );
  }

  // The foundation has no production dispatcher or authorized policy actor yet.
  // Exercise real transactions only inside the isolated integration runner.
  if (process.env.NODE_ENV !== "test" || !process.env.NODE_TEST_CONTEXT ||
      !process.env.TEST_DATABASE_URL || process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
    throw new ApiError(403, "FORBIDDEN", "Policy execution is disabled.");
  }

  const replay = (row: ExecutionRow) => {
    const action = validation.action!;
    if (row.organizationId !== validation.organizationId ||
        row.repositoryId !== validation.repositoryId || row.issueId !== validation.issueId ||
        row.evaluationId !== validation.evaluationId || row.policyRevisionId !== validation.policyRevisionId ||
        row.ruleId !== validation.ruleId || row.actionFingerprint !== validation.actionFingerprint ||
        row.evidenceSignature !== validation.evidenceSignature || row.mode !== mode ||
        row.approvedByUserId !== actorUserId || row.dedupeKey !== dedupeKey ||
        row.action !== action.databaseAction || row.targetType !== action.databaseTargetType ||
        row.maintenanceAction?.targetNumber !== validation.resource?.number ||
        !isDeepStrictEqual(row.requestPayload, action.requestPayload)) {
      throw new ApiError(409, "IDEMPOTENCY_CONFLICT",
        "This key was already used for a different execution.");
    }
    return toResult(row, true);
  };

  const existing = await prisma.policyExecution.findUnique({
    where: {
      organizationId_idempotencyKey: {
        organizationId: validation.organizationId,
        idempotencyKey
      }
    },
    include: executionInclude
  });
  if (existing) return replay(existing);

  const fresh = await validatePolicyRecommendation({
    ...validation, expectedActionFingerprint: validation.actionFingerprint ?? undefined,
    expectedEvidenceSignature: validation.evidenceSignature ?? undefined, now
  });
  if (!fresh.valid || fresh.issueId !== validation.issueId ||
      fresh.policyRevisionId !== validation.policyRevisionId ||
      fresh.resource?.number !== validation.resource?.number ||
      !isDeepStrictEqual(fresh.action, validation.action)) {
    throw new ApiError(409, "CONFLICT", "Recommendation identity or evidence changed.");
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const execution = await tx.policyExecution.create({
        data: {
          organizationId: validation.organizationId,
          repositoryId: validation.repositoryId,
          evaluationId: validation.evaluationId,
          policyRevisionId: validation.policyRevisionId,
          ruleId: validation.ruleId,
          issueId: validation.issueId,
          action: validation.action!.databaseAction,
          targetType: validation.action!.databaseTargetType,
          requestPayload: validation.action!.requestPayload as Prisma.InputJsonValue,
          actionFingerprint: validation.actionFingerprint!,
          evidenceSignature: validation.evidenceSignature!,
          mode,
          status: "APPROVED",
          approvedByUserId: actorUserId,
          approvedAt: now,
          expiresAt: new Date(now.getTime() + APPROVAL_TTL_MINUTES * 60_000),
          activeLockKey,
          dedupeKey,
          idempotencyKey,
          safetyChecks: safety as unknown as Prisma.InputJsonValue
        },
        select: { id: true }
      });

      const action = await persistActionIntent(tx, {
        organizationId: validation.organizationId,
        repositoryId: validation.repositoryId,
        actorUserId,
        action: validation.action!.databaseAction,
        targetType: validation.action!.databaseTargetType,
        targetIssueId: validation.issueId,
        targetNumber: validation.resource!.number,
        targetTitle: validation.resource!.title,
        targetHtmlUrl: validation.resource!.htmlUrl,
        targetStateAtRequest: validation.action!.expectedState,
        idempotencyKey: actionIdempotencyKey(execution.id),
        requestPayload: validation.action!.requestPayload,
        expectedState: validation.action!.expectedState,
        expectedUpdatedAt: new Date(validation.action!.expectedUpdatedAt),
        reversible: safety.reversible,
        undoOfActionId: null
      });

      await tx.policyExecution.update({
        where: { id: execution.id },
        data: {
          status: "QUEUED",
          maintenanceActionId: action.id
        }
      });

      const row = await tx.policyExecution.findUniqueOrThrow({
        where: { id: execution.id },
        include: executionInclude
      });
      return row;
    });

    return toResult(created, false);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const sameKey = await prisma.policyExecution.findUnique({
        where: {
          organizationId_idempotencyKey: {
            organizationId: validation.organizationId,
            idempotencyKey
          }
        },
        include: executionInclude
      });
      if (sameKey) return replay(sameKey);

      if (dedupeKey) {
        const sameDedupe = await prisma.policyExecution.findUnique({
          where: {
            organizationId_dedupeKey: {
              organizationId: validation.organizationId,
              dedupeKey
            }
          },
          include: executionInclude
        });
        if (sameDedupe) return replay(sameDedupe);
      }

      throw new ApiError(
        409,
        "CONFLICT",
        "Another execution is already active for this resource and action."
      );
    }
    throw error;
  }
};
