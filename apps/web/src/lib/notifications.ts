import { route } from "@/lib/navigation";

import type {
  NotificationCategory,
  NotificationMetadata,
  NotificationRecord
} from "./api/types";

/**
 * Pure presentation helpers for notifications.
 *
 * Keeping navigation and label decisions here makes the dropdown and the full
 * page agree, and lets the rules be unit tested without a browser. A
 * notification never grants access: these links point at pages that perform
 * their own server-side authorization.
 */

export const notificationCategoryLabel: Record<NotificationCategory, string> = {
  action_completion: "Action",
  github_activity: "GitHub",
  maintenance_attention: "Attention"
};

export const notificationCategoryTone: Record<
  NotificationCategory,
  "green" | "blue" | "amber"
> = {
  action_completion: "green",
  github_activity: "blue",
  maintenance_attention: "amber"
};

export const notificationCategoryDescription: Record<
  NotificationCategory,
  string
> = {
  action_completion: "When a triage action you requested finishes.",
  github_activity: "New issues, pull requests, comments, and reviews you opt into.",
  maintenance_attention: "High-severity maintenance items and their resolution."
};

export interface NotificationDestination {
  href: string;
  external: boolean;
  /**
   * True when the best we can do is a parent page because the exact related
   * resource is gone. The card still renders a working fallback rather than a
   * broken link.
   */
  approximate: boolean;
}

const metadataOf = (notification: NotificationRecord): NotificationMetadata | null =>
  notification.metadata;

/**
 * Resolves the destination for a notification.
 *
 * Priority:
 *  1. the internal action detail when an action is linked;
 *  2. a batch audit filter for bulk summaries;
 *  3. the exact GitHub target for GitHub activity;
 *  4. the repository issue/pull list for attention items;
 *  5. the repository page;
 *  6. no link at all.
 */
export const notificationDestination = (
  notification: NotificationRecord,
  workspaceSlug: string
): NotificationDestination | null => {
  if (notification.action?.id) {
    return {
      href: route.action(workspaceSlug, notification.action.id),
      external: false,
      approximate: false
    };
  }

  const metadata = metadataOf(notification);

  if (metadata?.targetKind === "batch" && metadata.batchId) {
    return {
      href: `${route.actions(workspaceSlug)}?batchId=${encodeURIComponent(metadata.batchId)}`,
      external: false,
      approximate: false
    };
  }

  if (notification.category === "github_activity" && metadata?.targetUrl) {
    return {
      href: metadata.targetUrl,
      external: true,
      approximate: false
    };
  }

  if (notification.repository) {
    const repository = notification.repository;

    if (metadata?.targetKind === "pull_request") {
      return {
        href: route.repoPulls(workspaceSlug, repository.name),
        external: false,
        approximate: true
      };
    }

    if (metadata?.targetKind === "issue" || notification.issue) {
      return {
        href: route.repoIssues(workspaceSlug, repository.name),
        external: false,
        approximate: true
      };
    }

    return {
      href: route.repository(workspaceSlug, repository.name),
      external: false,
      approximate: true
    };
  }

  return null;
};

/** Caps the badge at 99+ so a large backlog cannot break the topbar. */
export const formatUnreadCount = (count: number): string => {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(Math.floor(count));
};

export const unreadBadgeLabel = (count: number): string => {
  if (count <= 0) return "No unread notifications";
  if (count > 99) return "More than 99 unread notifications";
  return `${count} unread ${count === 1 ? "notification" : "notifications"}`;
};

export const markReadInList = (
  items: NotificationRecord[],
  notificationId: string,
  readAt: string
): NotificationRecord[] =>
  items.map((item) =>
    item.id === notificationId && !item.read
      ? { ...item, read: true, readAt }
      : item
  );

export const markAllReadInList = (
  items: NotificationRecord[],
  readAt: string
): NotificationRecord[] =>
  items.map((item) =>
    item.read ? item : { ...item, read: true, readAt }
  );

export const removeFromList = (
  items: NotificationRecord[],
  notificationId: string
): NotificationRecord[] => items.filter((item) => item.id !== notificationId);

/** De-duplicates a page append by id while preserving server order. */
export const appendNotifications = (
  current: NotificationRecord[],
  next: NotificationRecord[]
): NotificationRecord[] => {
  const seen = new Set(current.map((item) => item.id));
  return [...current, ...next.filter((item) => !seen.has(item.id))];
};

export const notificationMatchesFilter = (
  notification: NotificationRecord,
  filter: { state: "all" | "unread" | "read"; category: NotificationCategory | "all" }
): boolean => {
  if (filter.state === "unread" && notification.read) return false;
  if (filter.state === "read" && !notification.read) return false;
  if (filter.category !== "all" && notification.category !== filter.category) {
    return false;
  }
  return true;
};
