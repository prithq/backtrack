import { prisma } from "../repository-access.js";
import { type Prisma } from "@backtrack/database";
import type { Request } from "express";
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_FROM_DB,
  NOTIFICATION_CATEGORY_TO_DB,
  notificationDefaultEnabled,
  type NotificationCategory
} from "@backtrack/shared";

import { ApiError } from "../errors.js";
import { requireMembership } from "../auth/workspace.js";
import { parseInput } from "../http/validate.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import {
  notificationListQuerySchema,
  notificationPreferenceUpdateSchema,
  type NotificationListQuery,
  type NotificationPreferenceUpdate
} from "./schemas.js";

/**
 * Notification read service.
 *
 * Recipient identity comes only from the session. Workspace membership is
 * verified before every query, and every row is additionally constrained to the
 * session user, so cross-user and cross-workspace reads are impossible even if
 * an id is guessed.
 *
 * Related repository/issue/action rows are loaded in the same query. There is
 * no per-notification lookup. A notification never grants access: the linked
 * destination is resolved by its own page and authorization rules.
 */

type NotificationRow = Prisma.NotificationGetPayload<{
  include: {
    repository: {
      select: {
        id: true;
        name: true;
        fullName: true;
        availability: true;
        isArchived: true;
        htmlUrl: true;
      };
    };
    issue: {
      select: {
        id: true;
        number: true;
        title: true;
        htmlUrl: true;
        state: true;
        pullRequest: { select: { id: true } };
      };
    };
    action: {
      select: {
        id: true;
        status: true;
        targetNumber: true;
        targetTitle: true;
      };
    };
  };
}>;

const NOTIFICATION_INCLUDE = {
  repository: {
    select: {
      id: true,
      name: true,
      fullName: true,
      availability: true,
      isArchived: true,
      htmlUrl: true
    }
  },
  issue: {
    select: {
      id: true,
      number: true,
      title: true,
      htmlUrl: true,
      state: true,
      pullRequest: { select: { id: true } }
    }
  },
  action: {
    select: {
      id: true,
      status: true,
      targetNumber: true,
      targetTitle: true
    }
  }
} as const;

export interface NotificationRepositoryDto {
  id: string;
  name: string;
  fullName: string;
  availability: string;
  isArchived: boolean;
  htmlUrl: string;
}

export interface NotificationIssueDto {
  id: string;
  kind: "issue" | "pull_request";
  number: number;
  title: string;
  htmlUrl: string;
  state: string;
}

export interface NotificationActionDto {
  id: string;
  status: "pending" | "running" | "succeeded" | "failed";
  targetNumber: number;
  targetTitle: string;
}

export interface NotificationDto {
  id: string;
  category: NotificationCategory;
  type: string;
  title: string;
  body: string;
  read: boolean;
  readAt: string | null;
  createdAt: string;
  repository: NotificationRepositoryDto | null;
  issue: NotificationIssueDto | null;
  action: NotificationActionDto | null;
  metadata: Record<string, unknown> | null;
}

export interface NotificationListDto {
  items: NotificationDto[];
  nextCursor: string | null;
}

export interface NotificationPreferenceDto {
  category: NotificationCategory;
  enabled: boolean;
  isDefault: boolean;
  updatedAt: string | null;
}

export interface NotificationPreferencesDto {
  categories: NotificationPreferenceDto[];
}

const STATUS_FROM_DB: Record<string, NotificationActionDto["status"]> = {
  PENDING: "pending",
  RUNNING: "running",
  SUCCEEDED: "succeeded",
  FAILED: "failed"
};

/**
 * Metadata is written only by the worker, but it is still recursively bounded
 * before serialization so a future bug cannot leak a large or nested payload
 * through the notification API.
 */
const safeMetadataValue = (value: unknown, depth = 0): unknown => {
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    return value.slice(0, 500);
  }
  if (depth >= 2) return null;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((entry) => safeMetadataValue(entry, depth + 1));
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 20)
        .map(([key, entry]) => [key.slice(0, 64), safeMetadataValue(entry, depth + 1)])
    );
  }
  return null;
};

const safeMetadata = (value: Prisma.JsonValue | null): Record<string, unknown> | null => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const result = safeMetadataValue(value);
  return result && typeof result === "object" && !Array.isArray(result)
    ? (result as Record<string, unknown>)
    : null;
};

const toDto = (row: NotificationRow): NotificationDto => ({
  id: row.id,
  category: NOTIFICATION_CATEGORY_FROM_DB[row.category],
  type: row.type,
  title: row.title,
  body: row.body,
  read: row.readAt !== null,
  readAt: row.readAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  repository: row.repository
    ? {
        id: row.repository.id,
        name: row.repository.name,
        fullName: row.repository.fullName,
        availability: row.repository.availability,
        isArchived: row.repository.isArchived,
        htmlUrl: row.repository.htmlUrl
      }
    : null,
  issue: row.issue
    ? {
        id: row.issue.id,
        kind: row.issue.pullRequest ? "pull_request" : "issue",
        number: row.issue.number,
        title: row.issue.title,
        htmlUrl: row.issue.htmlUrl,
        state: row.issue.state
      }
    : null,
  action: row.action
    ? {
        id: row.action.id,
        status: STATUS_FROM_DB[row.action.status] ?? "failed",
        targetNumber: row.action.targetNumber,
        targetTitle: row.action.targetTitle
      }
    : null,
  metadata: safeMetadata(row.metadata)
});

interface DecodedCursor {
  createdAt: Date;
  id: string;
}

const encodeCursor = (row: { createdAt: Date; id: string }): string =>
  Buffer.from(JSON.stringify([row.createdAt.toISOString(), row.id]), "utf8").toString(
    "base64url"
  );

const decodeCursor = (cursor: string): DecodedCursor => {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8")
    ) as unknown;

    if (
      !Array.isArray(parsed) ||
      parsed.length !== 2 ||
      typeof parsed[0] !== "string" ||
      typeof parsed[1] !== "string"
    ) {
      throw new Error("shape");
    }

    const createdAt = new Date(parsed[0]);
    if (!Number.isFinite(createdAt.getTime()) || parsed[1].length === 0) {
      throw new Error("value");
    }

    return { createdAt, id: parsed[1] };
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid notification cursor");
  }
};

const unreadCount = async (
  recipientUserId: string,
  organizationId: string
): Promise<number> =>
  prisma.notification.count({
    where: {
      recipientUserId,
      organizationId,
      readAt: null,
      dismissedAt: null
    }
  });

export const listNotifications = async (
  request: Request,
  organizationId: string,
  rawQuery: unknown
): Promise<NotificationListDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  const query: NotificationListQuery = parseInput(notificationListQuerySchema, rawQuery);
  const cursor = query.cursor ? decodeCursor(query.cursor) : null;

  const rows = await prisma.notification.findMany({
    where: {
      organizationId,
      recipientUserId: context.user.id,
      dismissedAt: null,
      ...(query.category
        ? { category: NOTIFICATION_CATEGORY_TO_DB[query.category] }
        : {}),
      ...(query.state === "unread"
        ? { readAt: null }
        : query.state === "read"
          ? { readAt: { not: null } }
          : {}),
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } }
            ]
          }
        : {})
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    include: NOTIFICATION_INCLUDE
  });

  const page = rows.slice(0, query.limit);
  const hasMore = rows.length > query.limit;
  const last = page.at(-1);

  return {
    items: page.map(toDto),
    nextCursor: hasMore && last ? encodeCursor(last) : null
  };
};

export const getUnreadNotificationCount = async (
  request: Request,
  organizationId: string
): Promise<{ count: number }> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  return { count: await unreadCount(context.user.id, organizationId) };
};

export const markNotificationRead = async (
  request: Request,
  organizationId: string,
  notificationId: string
): Promise<{ id: string; read: true; readAt: string; unreadCount: number }> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const row = await prisma.notification.findFirst({
    where: {
      id: notificationId,
      organizationId,
      recipientUserId: context.user.id
    },
    select: { id: true, readAt: true }
  });

  if (!row) {
    throw new ApiError(404, "NOT_FOUND", "Notification not found");
  }

  const readAt = row.readAt ?? new Date();

  if (!row.readAt) {
    await prisma.notification.updateMany({
      where: {
        id: row.id,
        organizationId,
        recipientUserId: context.user.id,
        readAt: null
      },
      data: { readAt }
    });
  }

  return {
    id: row.id,
    read: true,
    readAt: readAt.toISOString(),
    unreadCount: await unreadCount(context.user.id, organizationId)
  };
};

export const markAllNotificationsRead = async (
  request: Request,
  organizationId: string
): Promise<{ updated: number; unreadCount: number }> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const result = await prisma.notification.updateMany({
    where: {
      organizationId,
      recipientUserId: context.user.id,
      readAt: null,
      dismissedAt: null
    },
    data: { readAt: new Date() }
  });

  return { updated: result.count, unreadCount: 0 };
};

export const dismissNotification = async (
  request: Request,
  organizationId: string,
  notificationId: string
): Promise<{ id: string; dismissedAt: string; unreadCount: number }> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const row = await prisma.notification.findFirst({
    where: {
      id: notificationId,
      organizationId,
      recipientUserId: context.user.id
    },
    select: { id: true, readAt: true, dismissedAt: true }
  });

  if (!row) {
    throw new ApiError(404, "NOT_FOUND", "Notification not found");
  }

  const dismissedAt = row.dismissedAt ?? new Date();

  if (!row.dismissedAt) {
    await prisma.notification.updateMany({
      where: {
        id: row.id,
        organizationId,
        recipientUserId: context.user.id,
        dismissedAt: null
      },
      data: {
        dismissedAt,
        readAt: row.readAt ?? dismissedAt
      }
    });
  }

  return {
    id: row.id,
    dismissedAt: dismissedAt.toISOString(),
    unreadCount: await unreadCount(context.user.id, organizationId)
  };
};

const toPreferenceDto = (
  category: NotificationCategory,
  explicit: { enabled: boolean; updatedAt: Date } | null,
  isManager: boolean
): NotificationPreferenceDto => ({
  category,
  enabled: explicit?.enabled ?? notificationDefaultEnabled(category, isManager),
  isDefault: explicit === null,
  updatedAt: explicit?.updatedAt.toISOString() ?? null
});

export const getNotificationPreferences = async (
  request: Request,
  organizationId: string
): Promise<NotificationPreferencesDto> => {
  const context = getAuthContext(request);
  const membership = await requireMembership(context.user.id, organizationId);
  const isManager =
    membership.roles.includes("owner") || membership.roles.includes("admin");

  const rows = await prisma.notificationPreference.findMany({
    where: { organizationId, userId: context.user.id },
    select: { category: true, enabled: true, updatedAt: true }
  });

  const byCategory = new Map(
    rows.map((row) => [NOTIFICATION_CATEGORY_FROM_DB[row.category], row])
  );

  return {
    categories: NOTIFICATION_CATEGORIES.map((category) =>
      toPreferenceDto(category, byCategory.get(category) ?? null, isManager)
    )
  };
};

export const updateNotificationPreference = async (
  request: Request,
  organizationId: string,
  rawInput: unknown
): Promise<NotificationPreferenceDto> => {
  const context = getAuthContext(request);
  const membership = await requireMembership(context.user.id, organizationId);
  const input: NotificationPreferenceUpdate = parseInput(
    notificationPreferenceUpdateSchema,
    rawInput
  );
  const isManager =
    membership.roles.includes("owner") || membership.roles.includes("admin");

  const row = await prisma.notificationPreference.upsert({
    where: {
      organizationId_userId_category: {
        organizationId,
        userId: context.user.id,
        category: NOTIFICATION_CATEGORY_TO_DB[input.category]
      }
    },
    create: {
      organizationId,
      userId: context.user.id,
      category: NOTIFICATION_CATEGORY_TO_DB[input.category],
      enabled: input.enabled
    },
    update: { enabled: input.enabled },
    select: { category: true, enabled: true, updatedAt: true }
  });

  return toPreferenceDto(
    NOTIFICATION_CATEGORY_FROM_DB[row.category],
    row,
    isManager
  );
};
