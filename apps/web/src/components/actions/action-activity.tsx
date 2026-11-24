"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { Tag } from "@/components/ui/tag";
import { formatRelativeTime } from "@/lib/dates";
import {
  actionIsTerminal,
  getTrackedActions,
  subscribeActions,
  type TrackedAction
} from "@/lib/action-tracker";

const tone = {
  pending: "amber",
  running: "amber",
  succeeded: "green",
  failed: "rust"
} as const;

/**
 * Global action watcher. It survives navigation and refresh because the tracker
 * persists only identifiers/metadata in localStorage. Polling stops when every
 * tracked action is terminal.
 */
export function ActionActivity({ userId }: { userId: string }) {
  const router = useRouter();
  // Start empty on both server and client so localStorage contents do not
  // produce a hydration mismatch. The subscription loads the real entries after
  // mount.
  const [entries, setEntries] = useState<TrackedAction[]>([]);
  const refreshed = useRef(new Set<string>());

  useEffect(() => {
    setEntries(getTrackedActions(userId));
    const unsubscribe = subscribeActions(userId, setEntries);
    return unsubscribe;
  }, [userId]);

  useEffect(() => {
    for (const entry of entries) {
      if (
        entry.status === "succeeded" &&
        !refreshed.current.has(entry.actionId)
      ) {
        refreshed.current.add(entry.actionId);
        router.refresh();
      }
    }
  }, [entries, router]);

  const pending = entries.filter((entry) => !actionIsTerminal(entry.status));
  const visible = entries.slice(0, 6);

  if (visible.length === 0) return null;

  return (
    <details className="group relative">
      <summary className="relative flex h-9 items-center gap-1.5 rounded-sm px-2 text-xs text-ink-soft transition-colors hover:bg-paper-sunk hover:text-ink">
        <Icon name="sync" size={15} className={pending.length > 0 ? "animate-spin" : ""} />
        <span className="hidden sm:inline">Actions</span>
        {pending.length > 0 ? (
          <span className="grid size-4 place-items-center rounded-full bg-amber-soft text-[10px] font-semibold text-amber">
            {pending.length}
          </span>
        ) : null}
        <span className="sr-only">Action activity</span>
      </summary>
      <div className="absolute right-0 top-full z-50 mt-1.5 w-80 rounded-md border border-rule bg-paper p-1 shadow-overlay">
        <div className="flex items-center justify-between px-2 py-1.5">
          <p className="text-xs font-semibold text-ink">Action activity</p>
          <span className="text-2xs text-ink-muted">
            {pending.length} running
          </span>
        </div>
        <ul className="divide-y divide-rule">
          {visible.map((entry) => (
            <li key={entry.actionId} className="px-2 py-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 text-2xs">
                    <Tag tone={tone[entry.status]}>{entry.status}</Tag>
                    <span className="font-medium text-ink">{entry.label}</span>
                    <span className="font-mono text-ink-muted">#{entry.number}</span>
                  </p>
                  <p className="mt-0.5 text-2xs text-ink-muted">
                    {formatRelativeTime(entry.createdAt)}
                    {entry.syncError ? " · status unavailable, retrying" : ""}
                  </p>
                  {entry.error ? (
                    <p className="mt-0.5 text-2xs text-rust">{entry.error}</p>
                  ) : null}
                  {entry.targetUrl ? (
                    <a
                      href={entry.targetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-0.5 inline-flex text-2xs font-medium text-blue hover:underline"
                    >
                      Open affected resource
                    </a>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="border-t border-rule px-2 py-2 text-2xs leading-relaxed text-ink-muted">
          Terminal actions stop polling. The repository view refreshes when a
          successful action completes; GitHub webhooks may still be catching up.
        </p>
      </div>
    </details>
  );
}
