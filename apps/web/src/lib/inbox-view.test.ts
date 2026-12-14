import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import InboxError from "../app/(app)/[workspace]/inbox/error";
import InboxLoading from "../app/(app)/[workspace]/inbox/loading";
import { InboxItemRow } from "../components/inbox/inbox-item";
import { EmptyInbox } from "../components/inbox/inbox-client";
import type { InboxItem } from "./api/types";

const item = (overrides: Partial<InboxItem> = {}): InboxItem => ({
  id: "issue-118",
  kind: "issue",
  number: 118,
  title: "Rate limit resets on reconnect",
  htmlUrl: "https://github.com/peerflow/core/issues/118",
  repository: {
    id: "repo-core",
    name: "core",
    fullName: "peerflow/core",
    availability: "AVAILABLE",
    isActive: true,
    isArchived: false,
    installationStatus: "ACTIVE"
  },
  section: "needs_attention",
  severity: "now",
  reason: {
    code: "security_label",
    message: "Security label, no decision",
    observedDays: 40,
    thresholdDays: 7
  },
  reasons: [],
  ageDays: 40,
  assignee: null,
  assignees: [],
  labels: ["security"],
  state: "open",
  remoteUpdatedAt: "2026-12-09T16:18:00.000Z",
  suggestedAction: {
    code: "review_security",
    label: "Review security issue",
    href: "https://github.com/peerflow/core/issues/118"
  },
  workflow: {
    state: "active",
    deferUntil: null,
    dismissedReason: null,
    updatedAt: null
  },
  ...overrides
});

const noop = () => undefined;

const row = (value: InboxItem) =>
  renderToStaticMarkup(
    createElement(InboxItemRow, {
      item: value,
      busy: false,
      onOpen: noop,
      onDefer: noop,
      onDismiss: noop,
      onRestore: noop
    })
  );

describe("inbox view states", () => {
  it("renders a populated actionable row with one next step and a quiet menu", () => {
    const html = row(item());

    assert.match(html, /Issue #118/);
    assert.match(html, /Rate limit resets on reconnect/);
    assert.match(html, /peerflow\/core/);
    assert.match(html, /Security label, no decision/);
    assert.match(html, /Review security issue on GitHub/);
    assert.match(html, /More actions for issue 118/);
    assert.match(html, /Defer until tomorrow/);
  });

  it("renders deferred and dismissed rows with restore instead of a next step", () => {
    const deferred = row(
      item({
        workflow: {
          state: "deferred",
          deferUntil: "2026-12-15T09:00:00.000Z",
          dismissedReason: null,
          updatedAt: "2026-12-14T12:00:00.000Z"
        }
      })
    );
    assert.match(deferred, /Deferred until/);
    assert.match(deferred, /Restore/);

    const dismissed = row(
      item({
        workflow: {
          state: "dismissed",
          deferUntil: null,
          dismissedReason: "Handled elsewhere",
          updatedAt: "2026-12-14T12:00:00.000Z"
        }
      })
    );
    assert.match(dismissed, /Dismissed/);
    assert.match(dismissed, /Handled elsewhere/);
  });

  it("renders the empty state for each view", () => {
    const active = renderToStaticMarkup(
      createElement(EmptyInbox, {
        state: "active",
        hasFilters: false,
        slug: "peerflow",
        repositoryName: null
      })
    );
    assert.match(active, /Nothing needs you right now/);
    assert.match(active, /Browse repositories/);

    const filtered = renderToStaticMarkup(
      createElement(EmptyInbox, {
        state: "active",
        hasFilters: true,
        slug: "peerflow",
        repositoryName: "peerflow/core"
      })
    );
    assert.match(filtered, /No items match this view/);
    assert.match(filtered, /Clear filters/);

    const deferred = renderToStaticMarkup(
      createElement(EmptyInbox, {
        state: "deferred",
        hasFilters: false,
        slug: "peerflow",
        repositoryName: null
      })
    );
    assert.match(deferred, /Nothing deferred/);
  });

  it("renders loading and error states", () => {
    const loading = renderToStaticMarkup(createElement(InboxLoading));
    assert.match(loading, /aria-busy="true"/);
    assert.match(loading, /Loading inbox/);

    const error = renderToStaticMarkup(
      createElement(InboxError, { error: new Error("failed"), reset: noop })
    );
    assert.match(error, /The inbox could not be read/);
    assert.match(error, /Try again/);
  });
});
