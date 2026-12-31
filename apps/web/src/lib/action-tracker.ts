"use client";

import type { ActionRecord } from "@/lib/api/types";
import { api, ApiError } from "@/lib/api/client";

/**
 * A small browser-side watcher for asynchronous actions.
 *
 * It persists only action identifiers and display metadata, never tokens or
 * payloads. Pending/running actions are polled; terminal actions are left alone
 * and disappear after two minutes. A refresh or navigation resumes watching
 * from localStorage.
 */

export interface TrackedAction {
  actionId: string;
  organizationId: string;
  repositoryId: string;
  label: string;
  number: number;
  targetUrl: string;
  status: ActionRecord["status"];
  error: string | null;
  createdAt: string;
  terminalAt: string | null;
  syncError: boolean;
}

type Listener = (entries: TrackedAction[]) => void;

const listeners = new Map<string, Set<Listener>>();
const cache = new Map<string, TrackedAction[]>();
let timer: ReturnType<typeof setTimeout> | null = null;
let polling = false;

const storageKey = (userId: string) => `backtrack.action-tracker.${userId}`;

const notify = (userId: string) => {
  const entries = cache.get(userId) ?? [];
  for (const listener of listeners.get(userId) ?? []) {
    listener([...entries]);
  }
};

const persist = (userId: string) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      storageKey(userId),
      JSON.stringify((cache.get(userId) ?? []).map(({ actionId, organizationId, repositoryId }) =>
        ({ actionId, organizationId, repositoryId })))
    );
  } catch {
    // Storage can be disabled; polling still works for this tab.
  }
};

const terminal = (status: ActionRecord["status"]) =>
  status === "succeeded" || status === "failed";

const load = (userId: string): TrackedAction[] => {
  if (cache.has(userId)) return cache.get(userId)!;
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    const parsed = raw ? (JSON.parse(raw) as TrackedAction[]) : [];
    // Never render stored repository snapshots. Reauthorize every reference
    // with the current session, including entries written by older clients.
    cache.set(userId, []);
    window.localStorage.removeItem(storageKey(userId));
    for (const { actionId, organizationId, repositoryId } of parsed.slice(0, 50)) {
      void api.getAction(organizationId, repositoryId, actionId).then((action) => {
        if (!terminal(action.status)) trackAction(userId, organizationId, action);
      }).catch(() => undefined);
    }
    return [];
  } catch {
    cache.set(userId, []);
    return [];
  }
};

const update = (userId: string, actionId: string, patch: Partial<TrackedAction>) => {
  const entries = load(userId);
  const index = entries.findIndex((entry) => entry.actionId === actionId);
  if (index === -1) return;
  entries[index] = { ...entries[index]!, ...patch };
  cache.set(userId, entries);
  persist(userId);
  notify(userId);
};

const remove = (userId: string, actionId: string) => {
  cache.set(
    userId,
    load(userId).filter((entry) => entry.actionId !== actionId)
  );
  persist(userId);
  notify(userId);
};

const schedule = () => {
  if (timer) return;
  const pending = [...cache.values()]
    .flat()
    .filter((entry) => !terminal(entry.status)).length;
  const delayMs = pending > 10 ? 12_000 : pending > 5 ? 8_000 : 4_000;

  timer = setTimeout(() => {
    timer = null;
    void pollAll();
  }, delayMs);
};

const pollAll = async () => {
  if (polling) return;
  polling = true;

  try {
    const jobs: Promise<void>[] = [];

    for (const [userId, entries] of cache.entries()) {
      for (const entry of entries) {
        if (!terminal(entry.status)) {
          jobs.push(
            api
              .getAction(entry.organizationId, entry.repositoryId, entry.actionId)
              .then((action) => {
                update(userId, entry.actionId, {
                  status: action.status,
                  error: action.error?.message ?? null,
                  terminalAt: terminal(action.status)
                    ? new Date().toISOString()
                    : null,
                  syncError: false
                });
              })
              .catch((error) => {
                if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
                  remove(userId, entry.actionId);
                  return;
                }
                update(userId, entry.actionId, { syncError: true });
              })
          );
        }
      }
    }

    await Promise.all(jobs);

    // Expire terminal entries only after they have been visible for a while.
    const now = Date.now();
    for (const [userId, entries] of cache.entries()) {
      for (const entry of [...entries]) {
        if (
          entry.terminalAt &&
          now - new Date(entry.terminalAt).getTime() > 120_000
        ) {
          remove(userId, entry.actionId);
        }
      }
      if (load(userId).some((entry) => !terminal(entry.status))) {
        schedule();
      }
    }
  } finally {
    polling = false;
  }
};

export const trackAction = (
  userId: string,
  organizationId: string,
  action: ActionRecord
): void => {
  const entries = load(userId);
  const existing = entries.find((entry) => entry.actionId === action.id);

  if (existing) {
    update(userId, action.id, {
      status: action.status,
      error: action.error?.message ?? null,
      terminalAt: terminal(action.status) ? new Date().toISOString() : null
    });
  } else {
    entries.unshift({
      actionId: action.id,
      organizationId,
      repositoryId: action.repository.id,
      label: action.label,
      number: action.target.number,
      targetUrl: action.target.htmlUrl,
      status: action.status,
      error: action.error?.message ?? null,
      createdAt: action.createdAt,
      terminalAt: terminal(action.status) ? new Date().toISOString() : null,
      syncError: false
    });
    cache.set(userId, entries.slice(0, 50));
    persist(userId);
    notify(userId);
  }

  if (!terminal(action.status)) schedule();
};

export const trackActions = (
  userId: string,
  organizationId: string,
  actions: ActionRecord[]
): void => {
  for (const action of actions) trackAction(userId, organizationId, action);
};

export const subscribeActions = (
  userId: string,
  listener: Listener
): (() => void) => {
  const set = listeners.get(userId) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(userId, set);
  listener([...load(userId)]);
  if (getTrackedActions(userId).some((entry) => !terminal(entry.status))) {
    schedule();
  }

  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(userId);
  };
};

export const getTrackedActions = (userId: string): TrackedAction[] =>
  [...load(userId)];

export const actionIsTerminal = terminal;
