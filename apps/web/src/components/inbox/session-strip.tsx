"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { api } from "@/lib/api/client";
import type { InboxSession } from "@/lib/api/types";
import { formatSessionDuration } from "@/lib/inbox";

const storageKey = (userId: string, organizationId: string) =>
  `backtrack.inbox.session.${userId}.${organizationId}`;

export function SessionStrip({
  userId,
  organizationId,
  remaining,
  refreshToken
}: {
  userId: string | null;
  organizationId: string;
  remaining: number;
  refreshToken: number;
}) {
  const [since, setSince] = useState<string | null>(null);
  const [summary, setSummary] = useState<InboxSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!userId) return;
    try {
      setSince(window.localStorage.getItem(storageKey(userId, organizationId)));
    } catch {
      setSince(null);
    }
  }, [userId, organizationId]);

  useEffect(() => {
    if (!since || !userId) return;
    let active = true;
    setLoading(true);
    setError(false);

    api
      .getInboxSession(organizationId, since)
      .then((value) => {
        if (active) setSummary(value);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [since, userId, organizationId, refreshToken]);

  useEffect(() => {
    if (!since) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [since]);

  if (!userId) return null;

  const start = () => {
    const value = new Date().toISOString();
    setSince(value);
    setSummary(null);
    setNow(Date.now());
    try {
      window.localStorage.setItem(storageKey(userId, organizationId), value);
    } catch {
      // Private browsing can reject storage; the session still works in this tab.
    }
  };

  const end = () => {
    setSince(null);
    setSummary(null);
    try {
      window.localStorage.removeItem(storageKey(userId, organizationId));
    } catch {
      // Nothing to clean up when storage is unavailable.
    }
  };

  if (!since) {
    return (
      <div className="border-b border-rule py-2">
        <button
          type="button"
          onClick={start}
          className="inline-flex items-center gap-1.5 rounded-xs text-2xs text-ink-muted transition-colors hover:text-ink"
        >
          <Icon name="clock" size={13} />
          Start a maintenance session
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-rule py-2.5 text-2xs text-ink-muted">
      <span className="inline-flex items-center gap-1.5 font-medium text-ink-soft">
        <span className="size-1.5 rounded-full bg-green" aria-hidden="true" />
        Session
      </span>
      <span className="tabular">{formatSessionDuration(since, now)}</span>

      {loading && !summary ? (
        <span>Reading progress…</span>
      ) : error ? (
        <span role="status">Progress unavailable.</span>
      ) : summary ? (
        <>
          <span className="tabular">{summary.itemsReviewed} reviewed</span>
          <span className="tabular">{summary.actionsCompleted} completed</span>
          {summary.actionsPending > 0 ? (
            <span className="tabular text-amber">{summary.actionsPending} pending</span>
          ) : null}
          {summary.actionsFailed > 0 ? (
            <span className="tabular text-rust">{summary.actionsFailed} failed</span>
          ) : null}
          {summary.itemsDeferred > 0 ? (
            <span className="tabular">{summary.itemsDeferred} deferred</span>
          ) : null}
          {summary.itemsDismissed > 0 ? (
            <span className="tabular">{summary.itemsDismissed} dismissed</span>
          ) : null}
          <span className="ml-auto inline-flex items-center gap-3">
            <span className="tabular text-ink-soft">{remaining} remaining</span>
            <button
              type="button"
              onClick={end}
              className="rounded-xs text-ink-muted transition-colors hover:text-ink"
            >
              End
            </button>
          </span>
        </>
      ) : null}
    </div>
  );
}
