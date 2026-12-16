import { prisma } from "../repository-access.js";
import type { Request } from "express";

import { ApiError } from "../errors.js";
import { requireMembership } from "../auth/workspace.js";
import { parseInput } from "../http/validate.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import { inboxSessionQuerySchema } from "./schemas.js";
import type { InboxSessionDto } from "./types.js";

/** A maintenance session is a short working block, never an unbounded scan. */
export const MAX_INBOX_SESSION_HOURS = 24;
const HOUR_MS = 3_600_000;

/**
 * Session progress is derived from persisted workflow and action rows on every
 * read. Nothing is counted twice, and no queued or failed write is reported as
 * completed. The session boundary itself lives in the browser, so a refresh
 * keeps the same `since` value and the same progress.
 */
export const getInboxSessionSummary = async (
  request: Request,
  organizationId: string,
  rawQuery: unknown
): Promise<InboxSessionDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const query = parseInput(inboxSessionQuerySchema, rawQuery);
  const since = new Date(query.since);
  const now = new Date();

  if (since.getTime() > now.getTime()) {
    throw new ApiError(400, "VALIDATION_ERROR", "The session start must be in the past.");
  }
  if (now.getTime() - since.getTime() > MAX_INBOX_SESSION_HOURS * HOUR_MS) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `A maintenance session can last at most ${MAX_INBOX_SESSION_HOURS} hours.`
    );
  }

  const [
    actionsCompleted,
    actionsFailed,
    actionsPending,
    itemsDeferred,
    itemsDismissed,
    workflowDecisions,
    completedActionTargets
  ] = await Promise.all([
    prisma.maintenanceAction.count({
      where: {
        organizationId,
        actorUserId: context.user.id,
        status: "SUCCEEDED",
        completedAt: { gte: since, lte: now }
      }
    }),
    prisma.maintenanceAction.count({
      where: {
        organizationId,
        actorUserId: context.user.id,
        status: "FAILED",
        completedAt: { gte: since, lte: now }
      }
    }),
    prisma.maintenanceAction.count({
      where: {
        organizationId,
        actorUserId: context.user.id,
        status: { in: ["PENDING", "RUNNING"] },
        createdAt: { gte: since, lte: now }
      }
    }),
    prisma.inboxItemState.count({
      where: {
        organizationId,
        userId: context.user.id,
        state: "DEFERRED",
        updatedAt: { gte: since, lte: now },
        deferUntil: { gt: now }
      }
    }),
    prisma.inboxItemState.count({
      where: {
        organizationId,
        userId: context.user.id,
        state: "DISMISSED",
        updatedAt: { gte: since, lte: now }
      }
    }),
    prisma.inboxItemState.findMany({
      where: {
        organizationId,
        userId: context.user.id,
        updatedAt: { gte: since, lte: now }
      },
      select: { issueId: true }
    }),
    prisma.maintenanceAction.findMany({
      where: {
        organizationId,
        actorUserId: context.user.id,
        status: "SUCCEEDED",
        completedAt: { gte: since, lte: now }
      },
      select: { targetIssueId: true }
    })
  ]);

  const reviewed = new Set<string>([
    ...workflowDecisions.map((row) => row.issueId),
    ...completedActionTargets.map((row) => row.targetIssueId)
  ]);

  return {
    since: since.toISOString(),
    itemsReviewed: reviewed.size,
    actionsCompleted,
    actionsPending,
    actionsFailed,
    itemsDeferred,
    itemsDismissed
  };
};
