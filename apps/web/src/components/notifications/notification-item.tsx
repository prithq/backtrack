import Link from "next/link";

import { Icon } from "@/components/icons";
import { Tag } from "@/components/ui/tag";
import type { NotificationRecord } from "@/lib/api/types";
import { formatRelativeTime } from "@/lib/dates";
import {
  notificationCategoryLabel,
  notificationCategoryTone,
  notificationDestination
} from "@/lib/notifications";

/**
 * Presentational notification row shared by the topbar dropdown and the full
 * notification page. It renders states, not data fetching: the parent owns
 * read/dismiss requests so the backend response remains the source of truth.
 */
export function NotificationItem({
  notification,
  workspaceSlug,
  compact = false,
  onOpen,
  onDismiss,
  dismissing = false
}: {
  notification: NotificationRecord;
  workspaceSlug: string;
  compact?: boolean;
  onOpen?: (notification: NotificationRecord) => void;
  onDismiss?: (notification: NotificationRecord) => void;
  dismissing?: boolean;
}) {
  const destination = notificationDestination(notification, workspaceSlug);

  const body = (
    <>
      <span className="flex min-w-0 flex-1 items-start gap-2.5">
        <span
          className={`mt-1.5 size-1.5 shrink-0 rounded-full ${
            notification.read ? "bg-transparent" : "bg-blue"
          }`}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Tag tone={notificationCategoryTone[notification.category]}>
              {notificationCategoryLabel[notification.category]}
            </Tag>
            <span className="text-2xs text-ink-muted">
              {formatRelativeTime(notification.createdAt)}
            </span>
            {notification.read ? null : (
              <span className="sr-only">Unread</span>
            )}
          </span>
          <span
            className={`mt-1 block font-medium text-ink ${
              compact ? "text-xs" : "text-sm"
            } ${notification.read ? "" : "text-ink"}`}
          >
            {notification.title}
          </span>
          <span
            className={`mt-0.5 block text-ink-soft ${
              compact ? "line-clamp-2 text-2xs leading-4" : "text-xs leading-5"
            }`}
          >
            {notification.body}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-ink-muted">
            {notification.repository ? (
              <span className="font-mono">{notification.repository.fullName}</span>
            ) : null}
            {notification.issue ? (
              <span className="font-mono">#{notification.issue.number}</span>
            ) : null}
            {destination?.approximate ? (
              <span className="text-ink-muted">Open repository</span>
            ) : null}
            {destination?.external ? (
              <span className="inline-flex items-center gap-0.5">
                GitHub <Icon name="external" size={10} />
              </span>
            ) : null}
          </span>
        </span>
      </span>
    </>
  );

  return (
    <li
      className={`group relative border-b border-rule last:border-b-0 ${
        notification.read ? "bg-paper" : "bg-blue-soft/30"
      }`}
    >
      {destination ? (
        destination.external ? (
          <a
            href={destination.href}
            target="_blank"
            rel="noreferrer"
            onClick={() => onOpen?.(notification)}
            className="flex items-start gap-2 py-3 pl-3 pr-8 transition-colors hover:bg-paper-sunk"
          >
            {body}
          </a>
        ) : (
          <Link
            href={destination.href}
            onClick={() => onOpen?.(notification)}
            className="flex items-start gap-2 py-3 pl-3 pr-8 transition-colors hover:bg-paper-sunk"
          >
            {body}
          </Link>
        )
      ) : (
        <div className="py-3 pl-3 pr-8">
          {body}
          {!notification.read && onOpen ? (
            <button
              type="button"
              aria-label={`Mark as read: ${notification.title}`}
              onClick={() => onOpen(notification)}
              className="ml-3.5 mt-1 min-h-7 text-xs text-blue hover:underline"
            >
              Mark as read
            </button>
          ) : null}
        </div>
      )}

      {onDismiss ? (
        <button
          type="button"
          onClick={() => onDismiss(notification)}
          disabled={dismissing}
          aria-label={`Dismiss notification: ${notification.title}`}
          className="absolute right-1.5 top-2 grid size-6 place-items-center rounded-sm text-ink-muted opacity-100 sm:opacity-0 transition-opacity hover:bg-paper-inset hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 disabled:opacity-50"
        >
          <Icon name="close" size={12} />
        </button>
      ) : null}
    </li>
  );
}
