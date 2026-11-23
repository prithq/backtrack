import type {
  ActivityItem,
  HealthEvidence,
  HealthLabel,
  HealthWarningCode,
  Installation,
  MetricSnapshot,
  Repository,
  WorkspaceHealthRepository
} from "./api/types";
import { formatShortDate, startOfUtcWeek } from "./dates";
import { formatDuration } from "./format";

export type RepositoryState = "current" | "syncing" | "paused" | "never-synced" | "removed";

export interface RepositoryView {
  repository: Repository;
  health: { score: number; label: HealthLabel } | null;
  openIssues: number;
  openPullRequests: number;
  staleOpenIssues: number;
  attention: number;
  state: RepositoryState;
  warnings: HealthWarningCode[];
}

export function repositoryState(
  repository: Repository,
  installations: Installation[] = []
): RepositoryState {
  if (repository.availability === "REMOVED") return "removed";
  if (repository.availability === "SUSPENDED") return "paused";

  const installation = installations.find((entry) => entry.id === repository.installationId);
  if (installation && installation.status !== "ACTIVE") return "paused";

  if (!repository.isActive) {
    return repository.lastSyncedAt ? "paused" : "never-synced";
  }

  return repository.lastSyncedAt ? "current" : "never-synced";
}

/**
 * The API owns repository state, health, and counts. The view only merges the
 * authoritative workspace-health row with the raw repository record that
 * settings and links need.
 */
export function buildRepositoryView(
  repository: Repository,
  health: WorkspaceHealthRepository | undefined,
  attention = 0
): RepositoryView {
  return {
    repository,
    health:
      health && health.score !== null && health.label !== null
        ? { score: health.score, label: health.label }
        : null,
    openIssues: health?.openIssues ?? 0,
    openPullRequests: health?.openPullRequests ?? 0,
    staleOpenIssues: health?.staleOpenIssues ?? 0,
    attention,
    state: (health?.repository.state ?? repositoryState(repository)) as RepositoryState,
    warnings: health?.warnings ?? []
  };
}

export interface Vital {
  key: string;
  label: string;
  value: string;
  change: string;
  direction: "good" | "bad" | "flat";
  note: string;
  spark: number[];
}

const signed = (value: number): string => (value > 0 ? `+${value}` : `${value}`);

function historyValues(
  history: MetricSnapshot[],
  select: (snapshot: MetricSnapshot) => number | null
): number[] {
  return history
    .slice(-12)
    .map(select)
    .filter((value): value is number => value !== null);
}

export function buildVitals(
  metrics: MetricSnapshot,
  history: MetricSnapshot[]
): Vital[] {
  const first = history[0] ?? metrics;
  const issueDelta = metrics.openIssues - first.openIssues;
  const pullDelta = metrics.openPullRequests - first.openPullRequests;
  const contributorDelta = metrics.activeContributors30d - first.activeContributors30d;

  const responseNow = metrics.avgIssueFirstResponseSeconds;
  const responseBefore = first.avgIssueFirstResponseSeconds;
  const responseDelta =
    responseNow !== null && responseBefore !== null ? responseNow - responseBefore : null;

  const responseChange =
    responseDelta === null
      ? "No prior sample"
      : responseDelta === 0
        ? "Unchanged"
        : `${responseDelta < 0 ? "−" : "+"}${formatDuration(Math.abs(responseDelta))}`;

  return [
    {
      key: "issues",
      label: "Open issues",
      value: String(metrics.openIssues),
      change: signed(issueDelta),
      direction: issueDelta <= 0 ? "good" : "bad",
      note: "over the stored window",
      spark: historyValues(history, (snapshot) => snapshot.openIssues)
    },
    {
      key: "pulls",
      label: "Open pull requests",
      value: String(metrics.openPullRequests),
      change: signed(pullDelta),
      direction: pullDelta <= 0 ? "good" : "bad",
      note: `${metrics.staleOpenPullRequests} stale`,
      spark: historyValues(history, (snapshot) => snapshot.openPullRequests)
    },
    {
      key: "response",
      label: "Median first response",
      value:
        metrics.avgIssueFirstResponseSeconds === null
          ? "No sample"
          : formatDuration(metrics.avgIssueFirstResponseSeconds),
      change: responseChange,
      direction:
        responseDelta === null ? "flat" : responseDelta <= 0 ? "good" : "bad",
      note: "against a 3-day target",
      spark: historyValues(history, (snapshot) => snapshot.avgIssueFirstResponseSeconds)
    },
    {
      key: "contributors",
      label: "Active contributors",
      value: String(metrics.activeContributors30d),
      change: signed(contributorDelta),
      direction: contributorDelta >= 0 ? "good" : "bad",
      note: "in the last 30 days",
      spark: historyValues(history, (snapshot) => snapshot.activeContributors30d)
    }
  ];
}

/** Before the first snapshot exists, only counts are known. No change is invented. */
export function buildFallbackVitals(
  openIssues: number,
  openPullRequests: number,
  contributors: number
): Vital[] {
  const row = (key: string, label: string, value: number): Vital => ({
    key,
    label,
    value: String(value),
    change: "No snapshot yet",
    direction: "flat",
    note: "waiting for the first synchronization",
    spark: []
  });

  return [
    row("issues", "Open issues", openIssues),
    row("pulls", "Open pull requests", openPullRequests),
    row("contributors", "Contributors seen", contributors)
  ];
}

export interface ActivitySeries {
  weeks: string[];
  opened: number[];
  closed: number[];
  release?: { index: number; label: string };
  eventCount: number;
}

/**
 * Groups the recently fetched activity feed into Monday-based weeks. The feed
 * is bounded by the API page size, so the caller labels it as recent events
 * rather than claiming a complete historical count.
 */
export function buildActivitySeries(events: ActivityItem[], weeks = 12): ActivitySeries | null {
  if (events.length === 0) return null;

  const buckets = new Map<string, { opened: number; closed: number }>();
  const weekStarts: Date[] = [];

  const now = new Date();
  for (let index = weeks - 1; index >= 0; index -= 1) {
    const start = startOfUtcWeek(new Date(now.getTime() - index * 7 * 86_400_000));
    weekStarts.push(start);
    buckets.set(start.toISOString(), { opened: 0, closed: 0 });
  }

  for (const event of events) {
    const key = startOfUtcWeek(event.occurredAt).toISOString();
    const bucket = buckets.get(key);
    if (!bucket) continue;

    if (event.kind === "issue_opened") bucket.opened += 1;
    if (event.kind === "issue_closed") bucket.closed += 1;
  }

  const populated = weekStarts.filter((start) => {
    const bucket = buckets.get(start.toISOString());
    return bucket && (bucket.opened > 0 || bucket.closed > 0);
  });

  // Keep the chart honest: trim leading and trailing empty weeks.
  const first = weekStarts.find((start) => populated.includes(start));
  const last = [...weekStarts].reverse().find((start) => populated.includes(start));

  if (!first || !last) return null;

  const visible = weekStarts.filter((start) => start >= first && start <= last);

  return {
    weeks: visible.map((start) => formatShortDate(start)),
    opened: visible.map((start) => buckets.get(start.toISOString())?.opened ?? 0),
    closed: visible.map((start) => buckets.get(start.toISOString())?.closed ?? 0),
    eventCount: events.length
  };
}

export interface BacklogSummary {
  total: number;
  stale: number;
  unassigned: number;
}

/** Counts come from the latest server assessment, never recomputed here. */
export function buildBacklog(evidence: HealthEvidence): BacklogSummary {
  return {
    total: evidence.openIssues,
    stale: evidence.staleOpenIssues,
    unassigned: evidence.unassignedOpenIssues
  };
}
