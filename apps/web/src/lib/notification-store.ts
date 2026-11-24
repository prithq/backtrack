import { useEffect, useState } from "react";

import { api } from "@/lib/api/client";
import type { NotificationRecord } from "@/lib/api/types";
import {
  markAllReadInList,
  markReadInList,
  removeFromList
} from "@/lib/notifications";

/**
 * One notification polling layer for the whole browser session.
 *
 * The topbar badge and the notification page read the same store, so there is
 * one unread poll per user/workspace rather than one per component. Polling:
 *  - runs every 30 seconds while at least one component is subscribed;
 *  - is skipped while the document is hidden;
 *  - refreshes immediately when the tab becomes visible again if the count is
 *    stale;
 *  - never overlaps requests for the same key.
 *
 * Notification data itself is always fetched from the API. Nothing here
 * fabricates an event or an unread count.
 */

export interface NotificationSummaryState {
  unreadCount: number;
  recent: NotificationRecord[];
  recentLoading: boolean;
  recentError: string | null;
  unreadError: string | null;
  lastUnreadAt: number;
  lastRecentAt: number;
}

const EMPTY_STATE: NotificationSummaryState = {
  unreadCount: 0,
  recent: [],
  recentLoading: false,
  recentError: null,
  unreadError: null,
  lastUnreadAt: 0,
  lastRecentAt: 0
};

const POLL_MS = 30_000;
const VISIBLE_STALE_MS = 25_000;

const states = new Map<string, NotificationSummaryState>();
const listeners = new Map<string, Set<() => void>>();
const subscriptions = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setInterval>>();
const unreadInflight = new Map<string, Promise<void>>();
const recentInflight = new Map<string, Promise<void>>();

type NotificationMutation =
  | { type: "read"; id: string; readAt: string }
  | { type: "read-all"; readAt: string }
  | { type: "dismiss"; id: string };

const mutationListeners = new Map<
  string,
  Set<(mutation: NotificationMutation) => void>
>();

const emitMutation = (key: string, mutation: NotificationMutation): void => {
  for (const listener of mutationListeners.get(key) ?? []) {
    listener(mutation);
  }
};

const stateKey = (userId: string, organizationId: string): string =>
  `${userId}::${organizationId}`;

const getState = (key: string): NotificationSummaryState =>
  states.get(key) ?? EMPTY_STATE;

const publish = (key: string, patch: Partial<NotificationSummaryState>): void => {
  const next = { ...getState(key), ...patch };
  states.set(key, next);

  for (const listener of listeners.get(key) ?? []) {
    listener();
  }
};

const setError = (key: string, field: "unreadError" | "recentError", error: unknown) => {
  publish(key, {
    [field]:
      error instanceof Error ? error.message : "Notifications could not be loaded"
  });
};

const refreshUnread = async (userId: string, organizationId: string): Promise<void> => {
  const key = stateKey(userId, organizationId);
  const existing = unreadInflight.get(key);
  if (existing) return existing;

  const request = (async () => {
    try {
      const result = await api.getUnreadNotificationCount(organizationId);
      publish(key, {
        unreadCount: Math.max(0, result.count),
        unreadError: null,
        lastUnreadAt: Date.now()
      });
    } catch (error) {
      setError(key, "unreadError", error);
    } finally {
      unreadInflight.delete(key);
    }
  })();

  unreadInflight.set(key, request);
  return request;
};

const refreshRecent = async (
  userId: string,
  organizationId: string,
  limit = 6
): Promise<void> => {
  const key = stateKey(userId, organizationId);
  const existing = recentInflight.get(key);
  if (existing) return existing;

  publish(key, { recentLoading: true, recentError: null });

  const request = (async () => {
    try {
      const result = await api.listNotifications(organizationId, {
        state: "all",
        limit
      });
      publish(key, {
        recent: result.items,
        recentLoading: false,
        recentError: null,
        lastRecentAt: Date.now()
      });
    } catch (error) {
      setError(key, "recentError", error);
      publish(key, { recentLoading: false });
    } finally {
      recentInflight.delete(key);
    }
  })();

  recentInflight.set(key, request);
  return request;
};

const startPolling = (userId: string, organizationId: string): void => {
  const key = stateKey(userId, organizationId);
  if (timers.has(key)) return;

  timers.set(
    key,
    setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      void refreshUnread(userId, organizationId);
    }, POLL_MS)
  );
};

const stopPolling = (key: string): void => {
  const timer = timers.get(key);
  if (timer) {
    clearInterval(timer);
    timers.delete(key);
  }
};

let visibilityBound = false;

const bindVisibility = (): void => {
  if (visibilityBound || typeof document === "undefined") return;
  visibilityBound = true;

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;

    for (const key of timers.keys()) {
      const state = getState(key);
      if (Date.now() - state.lastUnreadAt < VISIBLE_STALE_MS) continue;

      const [userId, organizationId] = key.split("::");
      if (userId && organizationId) {
        void refreshUnread(userId, organizationId);
      }
    }
  });
};

export const subscribeNotificationSummary = (
  userId: string,
  organizationId: string,
  listener: () => void
): (() => void) => {
  const key = stateKey(userId, organizationId);
  const set = listeners.get(key) ?? new Set<() => void>();
  set.add(listener);
  listeners.set(key, set);

  subscriptions.set(key, (subscriptions.get(key) ?? 0) + 1);
  bindVisibility();
  startPolling(userId, organizationId);

  if (getState(key).lastUnreadAt === 0) {
    void refreshUnread(userId, organizationId);
  }

  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(key);

    const nextCount = Math.max(0, (subscriptions.get(key) ?? 1) - 1);
    if (nextCount === 0) {
      subscriptions.delete(key);
      stopPolling(key);
    } else {
      subscriptions.set(key, nextCount);
    }
  };
};

export const getNotificationSummary = (
  userId: string,
  organizationId: string
): NotificationSummaryState => getState(stateKey(userId, organizationId));

export const refreshNotificationSummary = async (
  userId: string,
  organizationId: string,
  options: { recent?: boolean } = {}
): Promise<void> => {
  await Promise.all([
    refreshUnread(userId, organizationId),
    options.recent ? refreshRecent(userId, organizationId) : Promise.resolve()
  ]);
};

export const refreshNotificationRecent = async (
  userId: string,
  organizationId: string
): Promise<void> => {
  await refreshRecent(userId, organizationId);
};

export const setUnreadNotificationCount = (
  userId: string,
  organizationId: string,
  count: number
): void => {
  publish(stateKey(userId, organizationId), {
    unreadCount: Math.max(0, count),
    unreadError: null,
    lastUnreadAt: Date.now()
  });
};

export const replaceRecentNotifications = (
  userId: string,
  organizationId: string,
  items: NotificationRecord[]
): void => {
  publish(stateKey(userId, organizationId), {
    recent: items,
    recentError: null,
    lastRecentAt: Date.now()
  });
};

/**
 * Applies a server-confirmed read and broadcasts it to every mounted
 * notification view. The full page and the topbar dropdown therefore stay
 * consistent without either fabricating state before the API responds.
 */
export const recordNotificationRead = (
  userId: string,
  organizationId: string,
  notificationId: string,
  readAt: string,
  unreadCount: number
): void => {
  const key = stateKey(userId, organizationId);
  const state = getState(key);
  publish(key, {
    unreadCount: Math.max(0, unreadCount),
    unreadError: null,
    lastUnreadAt: Date.now(),
    recent: markReadInList(state.recent, notificationId, readAt)
  });
  emitMutation(key, { type: "read", id: notificationId, readAt });
};

export const recordAllNotificationsRead = (
  userId: string,
  organizationId: string,
  readAt: string,
  unreadCount: number
): void => {
  const key = stateKey(userId, organizationId);
  const state = getState(key);
  publish(key, {
    unreadCount: Math.max(0, unreadCount),
    unreadError: null,
    lastUnreadAt: Date.now(),
    recent: markAllReadInList(state.recent, readAt)
  });
  emitMutation(key, { type: "read-all", readAt });
};

export const recordNotificationDismissed = (
  userId: string,
  organizationId: string,
  notificationId: string,
  unreadCount: number
): void => {
  const key = stateKey(userId, organizationId);
  const state = getState(key);
  publish(key, {
    unreadCount: Math.max(0, unreadCount),
    unreadError: null,
    lastUnreadAt: Date.now(),
    recent: removeFromList(state.recent, notificationId)
  });
  emitMutation(key, { type: "dismiss", id: notificationId });
};

export const subscribeNotificationMutations = (
  userId: string,
  organizationId: string,
  listener: (mutation: NotificationMutation) => void
): (() => void) => {
  const key = stateKey(userId, organizationId);
  const set = mutationListeners.get(key) ?? new Set();
  set.add(listener);
  mutationListeners.set(key, set);

  return () => {
    set.delete(listener);
    if (set.size === 0) mutationListeners.delete(key);
  };
};

export type { NotificationMutation };

/** React binding. The state object is replaced on every server update. */
export function useNotificationSummary(
  userId: string,
  organizationId: string | null
): NotificationSummaryState {
  const [, force] = useState(0);

  useEffect(() => {
    if (!organizationId) return;
    return subscribeNotificationSummary(userId, organizationId, () =>
      force((value) => value + 1)
    );
  }, [userId, organizationId]);

  return organizationId
    ? getNotificationSummary(userId, organizationId)
    : EMPTY_STATE;
}

export { EMPTY_STATE as EMPTY_NOTIFICATION_SUMMARY };
