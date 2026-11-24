"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api/client";
import type { NotificationRecord } from "@/lib/api/types";
import { formatUnreadCount, unreadBadgeLabel } from "@/lib/notifications";
import {
  recordAllNotificationsRead,
  recordNotificationDismissed,
  recordNotificationRead,
  refreshNotificationRecent,
  useNotificationSummary
} from "@/lib/notification-store";
import { route } from "@/lib/navigation";
import { NotificationItem } from "./notification-item";

/**
 * Topbar notification entry point.
 *
 * The unread badge reads the backend count. The recent list is refreshed when
 * the popover opens and whenever the unread count changes while it is open.
 * All read/dismiss operations call the API first and only then update the local
 * cache.
 */
export function NotificationCenter({
  userId,
  organizationId,
  workspaceSlug
}: {
  userId: string;
  organizationId: string;
  workspaceSlug: string;
}) {
  const summary = useNotificationSummary(userId, organizationId);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const previousCount = useRef(summary.unreadCount);

  useEffect(() => {
    if (!open) return;
    void refreshNotificationRecent(userId, organizationId);
  }, [open, userId, organizationId]);

  useEffect(() => {
    if (open && previousCount.current !== summary.unreadCount) {
      void refreshNotificationRecent(userId, organizationId);
    }
    previousCount.current = summary.unreadCount;
  }, [open, summary.unreadCount, userId, organizationId]);

  useEffect(() => {
    if (!open) return;

    const close = (event: MouseEvent) => {
      if (!detailsRef.current?.contains(event.target as Node)) {
        detailsRef.current?.removeAttribute("open");
        setOpen(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        detailsRef.current?.removeAttribute("open");
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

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
      .catch(() => {
        // The badge is refreshed by polling; a failed read must not fabricate a
        // local read state.
      });
  };

  const markAll = async () => {
    if (markingAll) return;
    setMarkingAll(true);

    try {
      const result = await api.markAllNotificationsRead(organizationId);
      recordAllNotificationsRead(
        userId,
        organizationId,
        new Date().toISOString(),
        result.unreadCount
      );
    } catch {
      // Leave the current state intact; the next poll re-syncs the badge.
    } finally {
      setMarkingAll(false);
    }
  };

  const dismiss = async (notification: NotificationRecord) => {
    if (busyId) return;
    setBusyId(notification.id);

    try {
      const result = await api.dismissNotification(organizationId, notification.id);
      recordNotificationDismissed(
        userId,
        organizationId,
        notification.id,
        result.unreadCount
      );
    } catch {
      // Keep the row; polling remains authoritative.
    } finally {
      setBusyId(null);
    }
  };

  const unreadBadge = formatUnreadCount(summary.unreadCount);

  return (
    <details
      ref={detailsRef}
      className="group relative"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary
        className="relative grid size-9 place-items-center rounded-sm text-ink-soft transition-colors hover:bg-paper-sunk hover:text-ink"
        aria-label={unreadBadgeLabel(summary.unreadCount)}
      >
        <Icon name="bell" size={16} />
        {summary.unreadCount > 0 ? (
          <span className="absolute right-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-blue px-1 text-[10px] font-semibold leading-4 text-paper">
            {unreadBadge}
          </span>
        ) : null}
      </summary>

      <div className="fixed inset-x-3 top-14 z-50 mt-1.5 flex max-h-[min(70vh,520px)] flex-col rounded-md border border-rule bg-paper shadow-overlay sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:w-[min(92vw,380px)]">
        <div className="flex items-center justify-between gap-3 border-b border-rule px-3 py-2">
          <div>
            <p className="text-xs font-semibold text-ink">Notifications</p>
            <p className="text-2xs text-ink-muted">
              {summary.unreadCount === 0
                ? "You are caught up"
                : `${summary.unreadCount} unread`}
            </p>
          </div>
          {summary.unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => void markAll()}
              disabled={markingAll}
              className="text-2xs font-medium text-blue hover:underline disabled:opacity-50"
            >
              {markingAll ? "Marking…" : "Mark all read"}
            </button>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {summary.recentLoading && summary.recent.length === 0 ? (
            <ul aria-busy="true" aria-label="Loading notifications">
              {[0, 1, 2].map((index) => (
                <li key={index} className="border-b border-rule px-3 py-3 last:border-b-0">
                  <Skeleton className="h-2.5 w-20" />
                  <Skeleton className="mt-2 h-3 w-4/5" />
                  <Skeleton className="mt-2 h-2.5 w-2/3" />
                </li>
              ))}
            </ul>
          ) : summary.recentError && summary.recent.length === 0 ? (
            <div className="px-3 py-5 text-center">
              <p className="text-xs font-medium text-ink">
                Notifications could not be loaded
              </p>
              <p className="mt-1 text-2xs text-ink-muted">{summary.recentError}</p>
              <button
                type="button"
                onClick={() => void refreshNotificationRecent(userId, organizationId)}
                className="mt-2 text-2xs font-medium text-blue hover:underline"
              >
                Try again
              </button>
            </div>
          ) : summary.recent.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <span className="mx-auto grid size-8 place-items-center rounded-full border border-rule bg-paper-sunk text-ink-muted">
                <Icon name="bell" size={15} />
              </span>
              <p className="mt-2 text-xs font-medium text-ink">No notifications yet</p>
              <p className="mt-1 text-2xs leading-4 text-ink-muted">
                Action results and attention changes will appear here.
              </p>
            </div>
          ) : (
            <ul>
              {summary.recent.map((notification) => (
                <NotificationItem
                  key={notification.id}
                  notification={notification}
                  workspaceSlug={workspaceSlug}
                  compact
                  onOpen={markRead}
                  onDismiss={(item) => void dismiss(item)}
                  dismissing={busyId === notification.id}
                />
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-rule px-3 py-2">
          <Link
            href={route.notifications(workspaceSlug)}
            className="text-2xs font-medium text-blue hover:underline"
          >
            View all notifications
          </Link>
          <Link
            href={`${route.settings(workspaceSlug)}#notifications`}
            className="text-2xs text-ink-muted hover:text-ink"
          >
            Preferences
          </Link>
        </div>
      </div>
    </details>
  );
}
