import { prisma, type AccessTransaction } from "../repository-access.js";
import type { Request } from "express";

import { ApiError } from "../errors.js";
import { requireMembership } from "../auth/workspace.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import { parseInput } from "../http/validate.js";
import {
  inboxDeferSchema,
  inboxDismissSchema,
  type InboxDeferInput
} from "./schemas.js";
import { loadInboxSource } from "./service.js";
import { buildInboxItems } from "./source.js";
import type { InboxItemDto } from "./types.js";

const DAY_MS = 86_400_000;

export const deferUntil = (input: InboxDeferInput, now: Date): Date => {
  if (input.until === "custom") {
    if (!input.date) {
      throw new ApiError(400, "VALIDATION_ERROR", "Choose a date for the custom deferral.");
    }
    const date = new Date(`${input.date}T09:00:00.000Z`);
    if (date.getTime() <= now.getTime()) {
      throw new ApiError(400, "VALIDATION_ERROR", "The deferral date must be in the future.");
    }
    return date;
  }
  if (input.until === "later_today") return new Date(now.getTime() + 4 * 3_600_000);
  if (input.until === "tomorrow") return new Date(now.getTime() + DAY_MS);
  return new Date(now.getTime() + 7 * DAY_MS);
};

/**
 * Confirms the conversation is currently in this workspace's inbox reading
 * before a personal decision is stored. This keeps defer/dismiss tied to the
 * same deterministic rules the list uses and prevents arbitrary issue ids from
 * being written into personal state.
 */
const loadEligibleItem = async (
  organizationId: string,
  issueId: string
): Promise<InboxItemDto> => {
  const issue = await prisma.issue.findFirst({
    where: { id: issueId, organizationId, deletedAt: null, state: "OPEN" },
    select: { repositoryId: true }
  });
  if (!issue) {
    throw new ApiError(404, "NOT_FOUND", "Inbox item not found");
  }

  const source = await loadInboxSource(organizationId, {
    repositoryId: issue.repositoryId,
    state: "active",
    limit: 30
  });
  const item = buildInboxItems(source, new Date()).find((entry) => entry.id === issueId);
  if (!item) {
    throw new ApiError(
      409,
      "CONFLICT",
      "This resource is not currently eligible for the inbox."
    );
  }
  return item;
};

export function persistDeferral(tx: AccessTransaction, organizationId: string, userId: string,
  repositoryId: string, issueId: string, until: Date) {
  return tx.inboxItemState.upsert({
    where: {
      organizationId_userId_issueId: {
        organizationId,
        userId,
        issueId
      }
    },
    create: {
      organizationId,
      userId,
      repositoryId,
      issueId,
      state: "DEFERRED",
      deferUntil: until
    },
    update: {
      repositoryId,
      state: "DEFERRED",
      deferUntil: until,
      dismissedReason: null,
      dismissedSeverity: null,
      dismissedReasonCode: null
    }
  });
}

export const deferInboxItem = async (
  request: Request,
  organizationId: string,
  issueId: string,
  rawInput: unknown
) => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  const input = parseInput(inboxDeferSchema, rawInput);
  const item = await loadEligibleItem(organizationId, issueId);
  const now = new Date();
  const until = deferUntil(input, now);

  const row = await persistDeferral(prisma, organizationId, context.user.id, item.repository.id, issueId, until);

  return {
    id: issueId,
    state: "deferred" as const,
    deferUntil: row.deferUntil!.toISOString()
  };
};

export const dismissInboxItem = async (
  request: Request,
  organizationId: string,
  issueId: string,
  rawInput: unknown
) => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  const input = parseInput(inboxDismissSchema, rawInput);
  const item = await loadEligibleItem(organizationId, issueId);

  await prisma.inboxItemState.upsert({
    where: {
      organizationId_userId_issueId: {
        organizationId,
        userId: context.user.id,
        issueId
      }
    },
    create: {
      organizationId,
      userId: context.user.id,
      repositoryId: item.repository.id,
      issueId,
      state: "DISMISSED",
      dismissedReason: input.reason ?? null,
      dismissedSeverity: item.severity,
      dismissedReasonCode: item.reason.code
    },
    update: {
      repositoryId: item.repository.id,
      state: "DISMISSED",
      deferUntil: null,
      dismissedReason: input.reason ?? null,
      dismissedSeverity: item.severity,
      dismissedReasonCode: item.reason.code
    }
  });

  return { id: issueId, state: "dismissed" as const };
};

/** Restoring only removes this member's reminder; the GitHub resource is untouched. */
export const restoreInboxItem = async (
  request: Request,
  organizationId: string,
  issueId: string
) => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  await prisma.inboxItemState.deleteMany({
    where: { organizationId, userId: context.user.id, issueId }
  });

  return { id: issueId, state: "active" as const };
};
