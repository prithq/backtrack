import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NotificationItem } from "../components/notifications/notification-item";
import { NotificationPageClient } from "../components/notifications/notification-page-client";
import { NotificationPreferences } from "../components/settings/notification-preferences";
import type { NotificationRecord } from "./api/types";
import {
  appendNotifications,
  formatUnreadCount,
  markAllReadInList,
  markReadInList,
  notificationDestination,
  notificationMatchesFilter,
  removeFromList,
  unreadBadgeLabel
} from "./notifications";

const notification = (
  overrides: Partial<NotificationRecord> = {}
): NotificationRecord => ({
  id: "n1",
  category: "action_completion",
  type: "action.succeeded",
  title: "Close issue succeeded",
  body: "#12 Close me in acme/repo.",
  read: false,
  readAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  repository: {
    id: "repo_1",
    name: "repo",
    fullName: "acme/repo",
    availability: "AVAILABLE",
    isArchived: false,
    htmlUrl: "https://github.com/acme/repo"
  },
  issue: null,
  action: {
    id: "action_1",
    status: "succeeded",
    targetNumber: 12,
    targetTitle: "Close me"
  },
  metadata: null,
  ...overrides
});

describe("notification presentation helpers", () => {
  it("caps the unread badge and labels it for assistive technology", () => {
    assert.equal(formatUnreadCount(0), "");
    assert.equal(formatUnreadCount(3), "3");
    assert.equal(formatUnreadCount(120), "99+");
    assert.equal(unreadBadgeLabel(0), "No unread notifications");
    assert.equal(unreadBadgeLabel(1), "1 unread notification");
    assert.equal(unreadBadgeLabel(120), "More than 99 unread notifications");
  });

  it("routes actions, batches, GitHub activity, attention, and repository fallbacks", () => {
    assert.deepEqual(notificationDestination(notification(), "acme"), {
      href: "/acme/actions/action_1",
      external: false,
      approximate: false
    });

    assert.deepEqual(
      notificationDestination(
        notification({
          action: null,
          metadata: { targetKind: "batch", batchId: "batch_1" }
        }),
        "acme"
      ),
      {
        href: "/acme/actions?batchId=batch_1",
        external: false,
        approximate: false
      }
    );

    assert.deepEqual(
      notificationDestination(
        notification({
          category: "github_activity",
          action: null,
          metadata: {
            targetUrl: "https://github.com/acme/repo/issues/10",
            targetKind: "issue"
          }
        }),
        "acme"
      ),
      {
        href: "https://github.com/acme/repo/issues/10",
        external: true,
        approximate: false
      }
    );

    assert.equal(
      notificationDestination(
        notification({
          category: "maintenance_attention",
          action: null,
          metadata: { targetKind: "pull_request" }
        }),
        "acme"
      )?.href,
      "/acme/repositories/repo/pulls"
    );

    assert.equal(
      notificationDestination(
        notification({ action: null, metadata: null }),
        "acme"
      )?.href,
      "/acme/repositories/repo"
    );

    assert.equal(
      notificationDestination(
        notification({ action: null, repository: null, metadata: null }),
        "acme"
      ),
      null
    );
  });

  it("applies read, read-all, dismiss, append, and filter updates deterministically", () => {
    const first = notification({ id: "a" });
    const second = notification({ id: "b", category: "github_activity" });

    const read = markReadInList([first, second], "a", "2026-01-02T00:00:00.000Z");
    assert.equal(read[0]?.read, true);
    assert.equal(read[1]?.read, false);

    const allRead = markAllReadInList([first, second], "2026-01-03T00:00:00.000Z");
    assert.equal(allRead.every((entry) => entry.read), true);

    assert.deepEqual(
      removeFromList([first, second], "a").map((entry) => entry.id),
      ["b"]
    );

    assert.deepEqual(
      appendNotifications([first], [first, second]).map((entry) => entry.id),
      ["a", "b"]
    );

    assert.equal(
      notificationMatchesFilter(first, { state: "unread", category: "all" }),
      true
    );
    assert.equal(
      notificationMatchesFilter(first, {
        state: "read",
        category: "all"
      }),
      false
    );
    assert.equal(
      notificationMatchesFilter(first, {
        state: "all",
        category: "github_activity"
      }),
      false
    );
  });
});

describe("notification component states", () => {
  it("renders unread and read rows with a destination", () => {
    const unread = renderToStaticMarkup(
      createElement(NotificationItem, {
        notification: notification(),
        workspaceSlug: "acme"
      })
    );
    assert.match(unread, /Close issue succeeded/);
    assert.match(unread, /Action/);
    assert.match(unread, /Unread/);
    assert.match(unread, /href="\/acme\/actions\/action_1"/);

    const read = renderToStaticMarkup(
      createElement(NotificationItem, {
        notification: notification({
          read: true,
          readAt: "2026-01-02T00:00:00.000Z"
        }),
        workspaceSlug: "acme"
      })
    );
    assert.doesNotMatch(read, />Unread</);
  });

  it("renders the loading state for the notification page", () => {
    const html = renderToStaticMarkup(
      createElement(NotificationPageClient, {
        userId: "user_1",
        organizationId: "org_1",
        workspaceSlug: "acme"
      })
    );

    assert.match(html, /Loading notifications/);
    assert.match(html, /Mark all read/);
  });

  it("renders the loading state for preferences", () => {
    const html = renderToStaticMarkup(
      createElement(NotificationPreferences, { organizationId: "org_1" })
    );

    assert.match(html, /aria-busy="true"/);
  });
});
