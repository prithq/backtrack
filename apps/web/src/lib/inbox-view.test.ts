import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import InboxError from "../app/(app)/[workspace]/inbox/error";
import InboxLoading from "../app/(app)/[workspace]/inbox/loading";
import { FocusedReview } from "../components/inbox/focused-review";
import { InboxDetail } from "../components/inbox/inbox-detail";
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
  signals: [],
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

    assert.match(html, /aria-haspopup="dialog"/);
    assert.match(html, /Issue #118/);
    assert.match(html, /Rate limit resets on reconnect/);
    assert.match(html, /peerflow\/core/);
    assert.match(html, /Security label, no decision/);
    assert.match(html, /Review security issue on GitHub/);
    assert.match(html, /More actions for issue 118/);
    assert.match(html, /Defer until tomorrow/);
  });

  it("keeps failed personal actions inside the named modal with a labelled note", () => {
    const html = renderToStaticMarkup(
      createElement(InboxDetail, {
        item: item(),
        organizationId: "org",
        workspaceSlug: "peerflow",
        capabilities: undefined,
        busy: false,
        error: "Unable to defer",
        onClose: noop,
        onDefer: noop,
        onDismiss: noop,
        onRestore: noop
      })
    );
    assert.match(html, /<dialog aria-labelledby="inbox-detail-issue-118"/);
    assert.match(html, /id="inbox-detail-issue-118"/);
    assert.match(html, /aria-label="Close detail panel"/);
    assert.match(html, /role="alert"[^>]*>Unable to defer/);
    assert.match(html, /for="dismiss-reason-issue-118"/);
    assert.match(html, /id="dismiss-reason-issue-118"/);
  });

  it("renders quiet contextual signals without turning them into badges", () => {
    const html = row(
      item({
        signals: [
          { kind: "needs_context", label: "Needs context", confidence: "moderate" },
          { kind: "first_contribution", label: "First contribution", confidence: "high" }
        ]
      })
    );

    assert.match(html, /Needs context/);
    assert.match(html, /First contribution/);
    assert.ok(!/rounded-full[^>]*>\s*Needs context/.test(html));
  });

  it("lets a context-aware waiting signal lead instead of a contradictory attention reason", () => {
    const html = row(
      item({
        reason: {
          code: "waiting_review",
          message: "Waiting 12 days for review",
          observedDays: 12,
          thresholdDays: 7
        },
        signals: [
          {
            kind: "waiting_for_contributor",
            label: "Waiting for contributor",
            confidence: "high"
          },
          { kind: "needs_context", label: "Needs context", confidence: "moderate" }
        ]
      })
    );

    assert.match(html, /Waiting for contributor/);
    assert.match(html, /Needs context/);
    assert.ok(!/Waiting 12 days for review/.test(html));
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

  it("keeps inventory, synchronization and end-of-page messages distinct", () => {
    const props = {
      state: "active" as const,
      hasFilters: false,
      slug: "peerflow",
      repositoryName: null
    };
    const disconnected = renderToStaticMarkup(
      createElement(EmptyInbox, { ...props, noRepositories: true })
    );
    assert.match(disconnected, /No repositories connected/);
    assert.match(disconnected, /href="\/peerflow\/settings"/);
    const syncing = renderToStaticMarkup(
      createElement(EmptyInbox, { ...props, syncing: true, hasFilters: true })
    );
    assert.match(syncing, /Repository sync in progress/);
    assert.doesNotMatch(syncing, /No items match/);
    const end = renderToStaticMarkup(
      createElement(EmptyInbox, { ...props, startHref: "/peerflow/inbox?kind=pull" })
    );
    assert.match(end, /No more items/);
    assert.match(end, /href="\/peerflow\/inbox\?kind=pull"/);
  });

  it("renders loading and error states", () => {
    const loading = renderToStaticMarkup(createElement(InboxLoading));
    assert.match(loading, /aria-busy="true"/);
    assert.match(loading, /role="status"/);
    assert.match(loading, /Loading inbox/);

    const error = renderToStaticMarkup(
      createElement(InboxError, { error: new Error("failed"), retry: noop })
    );
    assert.match(error, /The inbox could not be read/);
    assert.match(error, /role="alert"/);
    assert.match(error, /Try again/);
  });
});

it("does not announce a clear queue with incomplete coverage", () => {
  const html = renderToStaticMarkup(createElement(EmptyInbox, {
    state: "active", slug: "orbit", incomplete: true, hasFilters: false, repositoryName: null
  }));
  assert.match(html, /available data/);
  assert.doesNotMatch(html, /Nothing needs you/);
});

it("does not confuse a missing connection with a clear queue", () => {
  const html = renderToStaticMarkup(createElement(EmptyInbox, {
    state: "active", slug: "orbit", incomplete: true, noRepositories: true, hasFilters: false, repositoryName: null
  }));
  assert.match(html, /No repositories connected/);
  assert.match(html, /orbit\/settings/);
  assert.doesNotMatch(html, /Nothing needs you/);
});

it("keeps GitHub handoff separate from decisions and limits completion to the review", () => {
  const noop = () => undefined;
  const props = {
    total: 2, busy: false, onNext: noop, onExit: noop, onInspect: noop,
    onDefer: noop, onDismiss: noop
  };
  const first = renderToStaticMarkup(createElement(FocusedReview, { ...props, position: 0, item: item() }));
  assert.match(first, /Item 1 of 2/);
  assert.match(first, /href="https:\/\/github.com\/peerflow\/core\/issues\/118" target="_blank"/);
  assert.match(first, /View evidence/);
  const missing = renderToStaticMarkup(createElement(FocusedReview, { ...props, position: 1 }));
  assert.match(missing, /left the current view/);
  assert.match(missing, /Next item/);
  const end = renderToStaticMarkup(createElement(FocusedReview, { ...props, position: 2 }));
  assert.match(end, /End of this review/);
  assert.doesNotMatch(end, /Nothing needs you|Open in GitHub|Dismiss/);
});

import { FocusSummary } from "../components/inbox/focus";

it("summarizes personal decisions separately from successful actions", () => {
  const html = renderToStaticMarkup(createElement(FocusSummary, { session: {
    id: "session", repositoryId: null, total: 5, remaining: 1, status: "finished",
    done: { reviewed: 1, skipped: 2, deferred: 1, unavailable: 0 },
    targetMinutes: 10, elapsed: 673, successes: 0, current: null
  }}));
  assert.match(html, /Finished early/);
  assert.match(html, /11:13/);
  assert.match(html, /1 reviewed/);
  assert.match(html, /0 of your actions/);
  assert.doesNotMatch(html, /posted|resolved|saved hours/i);
});
