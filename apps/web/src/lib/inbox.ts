import type {
  InboxItem,
  InboxSection,
  InboxSummary,
  InboxWorkflowState
} from "./api/types";

export const INBOX_SECTIONS: {
  key: InboxSection;
  title: string;
  description: string;
}[] = [
  {
    key: "needs_attention",
    title: "Needs attention",
    description: "A decision or an owner is blocking this work."
  },
  {
    key: "up_next",
    title: "Up next",
    description: "Still waiting, but not yet urgent."
  },
  {
    key: "watch",
    title: "Watch",
    description: "Quiet work that may need a nudge."
  }
];

export const groupInboxItems = (
  items: InboxItem[]
): { key: InboxSection; title: string; description: string; items: InboxItem[] }[] =>
  INBOX_SECTIONS.map((section) => ({
    ...section,
    items: items.filter((item) => item.section === section.key)
  })).filter((section) => section.items.length > 0);

const severityCounters = {
  now: "needsAttention",
  soon: "upNext",
  watch: "watch"
} as const;

/**
 * Applies a personal decision to the server-provided summary for immediate
 * feedback. The next server render remains authoritative.
 */
export const withWorkflowState = (
  summary: InboxSummary,
  item: InboxItem,
  nextState: InboxWorkflowState
): InboxSummary => {
  if (item.workflow.state === nextState) return summary;

  const next = { ...summary };

  if (item.workflow.state === "active") {
    next.totalActive -= 1;
    next[severityCounters[item.severity]] -= 1;
  } else if (item.workflow.state === "deferred") {
    next.deferred -= 1;
  } else {
    next.dismissed -= 1;
  }

  if (nextState === "active") {
    next.totalActive += 1;
    next[severityCounters[item.severity]] += 1;
  } else if (nextState === "deferred") {
    next.deferred += 1;
  } else {
    next.dismissed += 1;
  }

  return next;
};

export const formatInboxAge = (ageDays: number): string => {
  if (ageDays <= 0) return "today";
  return ageDays === 1 ? "1 day open" : `${ageDays} days open`;
};

export const formatSessionDuration = (since: string, now = Date.now()): string => {
  const minutes = Math.max(1, Math.floor((now - new Date(since).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
};

export const severityLabel = (severity: InboxItem["severity"]): string =>
  severity === "now" ? "Now" : severity === "soon" ? "Soon" : "Watch";

export type InboxFilterState = {
  state: InboxWorkflowState;
  kind?: "issue" | "pull";
  severity?: "now" | "soon" | "watch";
  repositoryId?: string;
  view?: string;
  item?: string | null;
};

/** Builds a filter-preserving inbox URL; state stays explicit and readable. */
export const inboxHref = (slug: string, filters: InboxFilterState): string => {
  const params = new URLSearchParams();
  if (filters.state !== "active") params.set("state", filters.state);
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.severity) params.set("severity", filters.severity);
  if (filters.repositoryId) params.set("repositoryId", filters.repositoryId);
  if (filters.view) params.set("view", filters.view);
  if (filters.item) params.set("item", filters.item);

  const query = params.toString();
  return `/${slug}/inbox${query ? `?${query}` : ""}`;
};

export const viewLabel = (state: InboxWorkflowState): string =>
  state === "active" ? "Active" : state === "deferred" ? "Deferred" : "Dismissed";
