import { randomUUID } from "node:crypto";

import { prisma } from "../repository-access.js";
import { OUTBOX_EVENT_TYPES } from "@backtrack/github";
import type { Request } from "express";

import { requireRole } from "../auth/workspace.js";
import { ApiError } from "../errors.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import {
  notificationEventBelongsToOrganization,
  notificationEventsForOrganization
} from "./notifications.js";

const STALE_RUNNING_MS = 2 * 60 * 1_000;
const STALE_LOCK_MS = 2 * 60 * 1_000;

interface RecoveryInput {
  request: Request;
  organizationId: string;
  resourceId: string;
}

const authorize = async (request: Request, organizationId: string) => {
  const context = getAuthContext(request);
  await requireRole(context.user.id, organizationId, ["owner", "admin"]);
  return context;
};

export const getOperationalStatus = async (
  request: Request,
  organizationId: string
) => {
  await authorize(request, organizationId);
  const now = new Date();

  const [actions, notificationEvents, staleRunning, failedActions] = await Promise.all([
    prisma.maintenanceAction.groupBy({
      by: ["status"],
      where: { organizationId },
      _count: { _all: true }
    }),
    notificationEventsForOrganization(organizationId),
    prisma.maintenanceAction.count({
      where: {
        organizationId,
        status: "RUNNING",
        updatedAt: { lt: new Date(now.getTime() - STALE_RUNNING_MS) }
      }
    }),
    prisma.maintenanceAction.findMany({
      where: { organizationId, status: "FAILED" },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, errorCode: true, updatedAt: true }
    })
  ]);
  const countBy = (rows: { status: string; _count: { _all: number } }[], status: string) =>
    rows.find((row) => row.status === status)?._count._all ?? 0;

  return {
    actions: {
      pending: countBy(actions, "PENDING"),
      running: countBy(actions, "RUNNING"),
      staleRunning,
      failed: countBy(actions, "FAILED")
    },
    notifications: {
      pending: notificationEvents.filter((event) => event.status === "PENDING").length,
      dispatchFailed: notificationEvents.filter((event) => event.status === "FAILED").length,
      processingFailed: notificationEvents.filter((event) => event.processingError !== null).length
    },
    recentFailures: [
      ...failedActions.map((action) => ({
        id: action.id,
        kind: "action",
        code: action.errorCode,
        failedAt: action.updatedAt.toISOString()
      })),
      ...notificationEvents
      .filter((event) => event.status === "FAILED" || event.processingError !== null)
      .sort((a, b) => (b.failedAt?.getTime() ?? b.createdAt.getTime()) - (a.failedAt?.getTime() ?? a.createdAt.getTime()))
      .slice(0, 20)
      .map((event) => ({
        id: event.id,
        kind: "notification",
        failedAt: event.failedAt?.toISOString() ?? null
      }))
    ],
    timestamp: now.toISOString()
  };
};

export const recoverAction = async ({ request, organizationId, resourceId }: RecoveryInput) => {
  const context = await authorize(request, organizationId);
  const recoveredAt = new Date();

  return prisma.$transaction(async (tx) => {
    const action = await tx.maintenanceAction.findFirst({
      where: { id: resourceId, organizationId },
      select: { id: true, status: true, updatedAt: true, errorCode: true }
    });
    if (!action) throw new ApiError(404, "NOT_FOUND", "Action not found");

    const stale = action.status === "RUNNING" &&
      recoveredAt.getTime() - action.updatedAt.getTime() > STALE_RUNNING_MS;
    const unknown = action.status === "FAILED" &&
      (action.errorCode === "GITHUB_OUTCOME_UNKNOWN" || action.errorCode === "OUTBOX_FAILED");
    if (!unknown && !stale) {
      throw new ApiError(409, "CONFLICT", "Only unknown-outcome, dispatch-failed, or stale-running actions can be recovered");
    }

    const reset = await tx.maintenanceAction.updateMany({
      where: {
        id: action.id,
        organizationId,
        OR: [
          {
            status: "FAILED",
            errorCode: action.errorCode,
            updatedAt: action.updatedAt
          },
          { status: "RUNNING", updatedAt: action.updatedAt }
        ]
      },
      data: {
        status: "PENDING",
        executionToken: null,
        recoveryCount: { increment: 1 },
        recoveredByUserId: context.user.id,
        recoveredAt,
        completedAt: null,
        errorCode: "RECOVERY_PENDING",
        errorMessage: "Recovery queued; GitHub state will be reconciled before another write."
      }
    });
    if (reset.count !== 1) throw new ApiError(409, "CONFLICT", "Action state changed; retry recovery");

    const outbox = await tx.outboxEvent.findUnique({ where: { dedupeKey: `action:${action.id}` } });
    if (!outbox) throw new ApiError(409, "CONFLICT", "Action dispatch record is missing");
    const claimed = await tx.outboxEvent.updateMany({
      where: {
        id: outbox.id,
        OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(recoveredAt.getTime() - STALE_LOCK_MS) } }]
      },
      data: {
        status: "PENDING",
        availableAt: recoveredAt,
        publishedAt: null,
        lastError: null,
        lockedAt: recoveredAt,
        lockedBy: `recovery:${randomUUID()}`,
        recoveredByUserId: context.user.id,
        recoveredAt
      }
    });
    if (claimed.count !== 1) throw new ApiError(409, "CONFLICT", "Action dispatch is currently active; retry shortly");

    return { id: action.id, status: "pending", recoveredAt: recoveredAt.toISOString() };
  });
};

export const recoverNotification = async ({ request, organizationId, resourceId }: RecoveryInput) => {
  const context = await authorize(request, organizationId);
  const recoveredAt = new Date();

  return prisma.$transaction(async (tx) => {
    const event = await tx.outboxEvent.findFirst({
      where: { id: resourceId, eventType: OUTBOX_EVENT_TYPES.emitNotification }
    });
    if (!event) throw new ApiError(404, "NOT_FOUND", "Notification event not found");
    const owned = await notificationEventBelongsToOrganization(tx, organizationId, event);
    if (!owned) throw new ApiError(404, "NOT_FOUND", "Notification event not found");
    if (event.status !== "FAILED" && event.processingError === null) {
      throw new ApiError(409, "CONFLICT", "Only failed notification events can be recovered");
    }

    const claimed = await tx.outboxEvent.updateMany({
      where: {
        id: event.id,
        AND: [
          { OR: [{ status: "FAILED" }, { processingError: { not: null } }] },
          { OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(recoveredAt.getTime() - STALE_LOCK_MS) } }] }
        ]
      },
      data: {
        status: "PENDING",
        availableAt: recoveredAt,
        publishedAt: null,
        lastError: null,
        processingError: null,
        failedAt: null,
        lockedAt: recoveredAt,
        lockedBy: `recovery:${randomUUID()}`,
        recoveredByUserId: context.user.id,
        recoveredAt
      }
    });
    if (claimed.count !== 1) throw new ApiError(409, "CONFLICT", "Notification state changed; retry recovery");
    return { id: event.id, status: "pending", recoveredAt: recoveredAt.toISOString() };
  });
};
