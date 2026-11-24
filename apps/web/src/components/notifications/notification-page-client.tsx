"use client";

import { useEffect, useMemo, useState } from "react";

import { Icon } from "@/components/icons";
import { NotificationItem } from "@/components/notifications/notification-item";
import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { Tag } from "@/components/ui/tag";
import { api } from "@/lib/api/client";
import type {
  NotificationCategory,
  NotificationReadState,
  NotificationRecord
} from "@/lib/api/types";
import {
  markAllReadInList,
  markReadInList,
  notificationCategoryLabel,
  removeFromList
} from "@/lib/notifications";
import {
  recordAllNotificationsRead,
  recordNotificationDismissed,
  recordNotificationRead,
  subscribeNotificationMutations
} from "@/lib/notification-store";

const PAGE_SIZE = 20;

const categories: (NotificationCategory | "all")[] = [
  "all",
  "action_completion",
  "github_activity",
  "maintenance_attention"
];

const filters: { value: NotificationReadState; label: string }[] = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "read", label: "Read" }
];

export function NotificationPageClient({
  userId,
  organizationId,
  workspaceSlug
}: {
  userId: string;
  organizationId: string;
  workspaceSlug: string;
}) {
  const [state, setState] = useState<NotificationReadState>("all");
  const [category, setCategory] = useState<NotificationCategory | "all">("all");
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    void api
      .listNotifications(organizationId, {
        state,
        category,
        limit: PAGE_SIZE
      })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Notifications could not be loaded"
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [organizationId, state, category, reloadToken]);

  useEffect(() => {
    return subscribeNotificationMutations(
      userId,
      organizationId,
      (mutation) => {
        if (mutation.type === "read") {
          setItems((current) =>
            state === "unread"
              ? removeFromList(current, mutation.id)
              : markReadInList(current, mutation.id, mutation.readAt)
          );
        } else if (mutation.type === "read-all") {
          setItems((current) =>
            state === "unread"
              ? []
              : markAllReadInList(current, mutation.readAt)
          );
        } else {
          setItems((current) => removeFromList(current, mutation.id));
        }
      }
    );
  }, [userId, organizationId, state]);

  const unreadVisible = useMemo(
    () => items.filter((item) => !item.read).length,
    [items]
  );

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setActionError(null);

    try {
      const page = await api.listNotifications(organizationId, {
        state,
        category,
        cursor: nextCursor,
        limit: PAGE_SIZE
      });

      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setNextCursor(page.nextCursor);
    } catch (loadError) {
      setActionError(
        loadError instanceof Error
          ? loadError.message
          : "More notifications could not be loaded"
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const markRead = (notification: NotificationRecord) => {
    if (notification.read) return;

    void api
      .markNotificationRead(organizationId, notification.id)
      .then((result) => {
        recordNotificationRead(
          userId,
          organizationId,
          notification.id,
          result.readAt,
          result.unreadCount
        );
      })
      .catch((readError: unknown) => {
        setActionError(
          readError instanceof Error
            ? readError.message
            : "The notification could not be marked read"
        );
      });
  };

  const markAll = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    setActionError(null);

    try {
      const result = await api.markAllNotificationsRead(organizationId);
      recordAllNotificationsRead(
        userId,
        organizationId,
        new Date().toISOString(),
        result.unreadCount
      );
    } catch (readError) {
      setActionError(
        readError instanceof Error
          ? readError.message
          : "Notifications could not be marked read"
      );
    } finally {
      setMarkingAll(false);
    }
  };

  const dismiss = async (notification: NotificationRecord) => {
    if (busyId) return;
    setBusyId(notification.id);
    setActionError(null);

    try {
      const result = await api.dismissNotification(organizationId, notification.id);
      recordNotificationDismissed(
        userId,
        organizationId,
        notification.id,
        result.unreadCount
      );
    } catch (dismissError) {
      setActionError(
        dismissError instanceof Error
          ? dismissError.message
          : "The notification could not be dismissed"
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2 border-y border-rule py-3">
        <div
          className="flex rounded-sm border border-rule bg-paper p-0.5"
          role="group"
          aria-label="Read state"
        >
          {filters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setState(filter.value)}
              aria-pressed={state === filter.value}
              className={`rounded-xs px-2.5 py-1 text-2xs font-medium transition-colors ${
                state === filter.value
                  ? "bg-ink text-paper"
                  : "text-ink-soft hover:bg-paper-sunk hover:text-ink"
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-2xs text-ink-muted">
          <span className="sr-only sm:not-sr-only">Category</span>
          <select
            value={category}
            onChange={(event) =>
              setCategory(event.target.value as NotificationCategory | "all")
            }
            className="field h-8 w-auto min-w-[150px]"
          >
            {categories.map((value) => (
              <option key={value} value={value}>
                {value === "all"
                  ? "All categories"
                  : notificationCategoryLabel[value]}
              </option>
            ))}
          </select>
        </label>

        <div className="ml-auto flex items-center gap-2">
          {unreadVisible > 0 ? (
            <Tag tone="blue">{unreadVisible} unread here</Tag>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void markAll()}
            disabled={markingAll}
          >
            {markingAll ? "Marking…" : "Mark all read"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setReloadToken((value) => value + 1)}
          >
            <Icon name="sync" size={12} />
            Refresh
          </Button>
        </div>
      </div>

      {actionError ? (
        <p
          role="alert"
          className="mt-3 rounded-sm border border-rust/30 bg-rust-soft px-3 py-2 text-xs text-rust"
        >
          {actionError}
        </p>
      ) : null}

      <section aria-labelledby="notification-list-heading" className="mt-5">
        <h2 id="notification-list-heading" className="sr-only">
          Notifications
        </h2>

        {loading ? (
          <ul aria-busy="true" aria-label="Loading notifications" className="border-y border-rule">
            {[0, 1, 2, 3].map((index) => (
              <li key={index} className="border-b border-rule px-3 py-4 last:border-b-0">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-2.5 w-16" />
                  <Skeleton className="h-2.5 w-20" />
                </div>
                <Skeleton className="mt-2.5 h-4 w-3/5" />
                <Skeleton className="mt-2 h-3 w-4/5" />
              </li>
            ))}
          </ul>
        ) : error ? (
          <StatePanel
            tone="error"
            title="Notifications could not be loaded"
            description={error}
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setReloadToken((value) => value + 1)}
              >
                Try again
              </Button>
            }
            detail="The notification list always comes from the backend. Your unread count is unaffected by this error."
          />
        ) : items.length === 0 ? (
          <StatePanel
            title={
              state === "unread"
                ? "No unread notifications"
                : state === "read"
                  ? "No read notifications"
                  : "No notifications yet"
            }
            description={
              state === "unread"
                ? "Everything has been read. New action results and attention changes will appear here."
                : "Action results, GitHub activity you opt into, and high-severity attention changes will appear here."
            }
            detail="Preferences control which categories are generated. Notifications are created by the backend worker, not the browser."
          />
        ) : (
          <>
            <ul className="border-y border-rule">
              {items.map((notification) => (
                <NotificationItem
                  key={notification.id}
                  notification={notification}
                  workspaceSlug={workspaceSlug}
                  onOpen={markRead}
                  onDismiss={(item) => void dismiss(item)}
                  dismissing={busyId === notification.id}
                />
              ))}
            </ul>

            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-2xs text-ink-muted">
                Showing {items.length}
                {nextCursor ? " loaded notifications" : " notifications"}
              </p>
              {nextCursor ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void loadMore()}
                  disabled={loadingMore}
                >
                  {loadingMore ? "Loading…" : "Load more"}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
