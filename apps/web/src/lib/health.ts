import type { MetricSnapshot } from "./api/types";
import { formatShortDate, startOfUtcDay } from "./dates";

/**
 * Deterministic maintenance index.
 *
 * There is no health endpoint. This derivation is the documented client-side
 * contract until the same formula is promoted to the server:
 *
 *  - triage coverage   (35%): share of open issues that have an owner
 *  - first response    (30%): median first issue response against a 3-day target
 *  - review turnaround (20%): median first review against a 2-day target
 *  - backlog pressure  (15%): share of open issues that are not stale
 *
 * Missing samples are excluded and the remaining weights are renormalised;
 * they are never replaced by an estimate. All inputs come from a persisted
 * RepositoryMetricSnapshot, so the same inputs always produce the same index.
 */

export type HealthLabel = "Healthy" | "Steady" | "Strained" | "At risk";

export interface HealthComponent {
  key: "triage" | "response" | "review" | "backlog";
  label: string;
  score: number | null;
  weight: number;
  definition: string;
}

export interface HealthResult {
  score: number | null;
  label: HealthLabel | null;
  components: HealthComponent[];
  /** Sum of score × weight before normalising for missing components. */
  weighted: number | null;
  /** Share of the nominal weight that had a usable sample. */
  confidence: number;
}

export interface HealthPoint {
  label: string;
  date: string;
  score: number;
}

const FIRST_RESPONSE_TARGET_SECONDS = 3 * 86_400;
const FIRST_REVIEW_TARGET_SECONDS = 2 * 86_400;

const definitions = {
  triage: "Share of open issues that already have an assignee.",
  response: "Median time to a maintainer's first reply on a new issue, against a 3-day target.",
  review: "Median time from a ready pull request to its first substantive review, against a 2-day target.",
  backlog: "Share of open issues that still show activity inside the stale window."
} as const;

const clamp = (value: number): number => Math.max(0, Math.min(100, value));

const shareScore = (open: number, affected: number): number =>
  open <= 0 ? 100 : Math.round(clamp(100 - (affected / open) * 100));

const latencyScore = (seconds: number | null, targetSeconds: number): number | null =>
  seconds === null ? null : Math.round(clamp(100 - (seconds / targetSeconds) * 100));

export function healthLabel(score: number | null): HealthLabel | null {
  if (score === null) return null;

  if (score >= 80) return "Healthy";
  if (score >= 60) return "Steady";
  if (score >= 40) return "Strained";
  return "At risk";
}

export function computeHealth(snapshot: MetricSnapshot): HealthResult {
  const components: HealthComponent[] = [
    {
      key: "triage",
      label: "Triage coverage",
      score: shareScore(snapshot.openIssues, snapshot.unassignedOpenIssues),
      weight: 0.35,
      definition: definitions.triage
    },
    {
      key: "response",
      label: "First response",
      score: latencyScore(snapshot.avgIssueFirstResponseSeconds, FIRST_RESPONSE_TARGET_SECONDS),
      weight: 0.3,
      definition: definitions.response
    },
    {
      key: "review",
      label: "Review turnaround",
      score: latencyScore(
        snapshot.avgPullRequestFirstReviewSeconds,
        FIRST_REVIEW_TARGET_SECONDS
      ),
      weight: 0.2,
      definition: definitions.review
    },
    {
      key: "backlog",
      label: "Backlog pressure",
      score: shareScore(snapshot.openIssues, snapshot.staleOpenIssues),
      weight: 0.15,
      definition: definitions.backlog
    }
  ];

  const available = components.filter(
    (component): component is HealthComponent & { score: number } => component.score !== null
  );
  const availableWeight = available.reduce((sum, component) => sum + component.weight, 0);
  const weighted = available.reduce(
    (sum, component) => sum + component.score * component.weight,
    0
  );
  const score =
    availableWeight > 0 ? Math.round(weighted / availableWeight) : null;

  return {
    score,
    label: healthLabel(score),
    components,
    weighted: availableWeight > 0 ? weighted : null,
    confidence: Math.round(availableWeight * 100)
  };
}

/** One point per persisted snapshot. Gaps are gaps: nothing is interpolated. */
export function computeHealthHistory(snapshots: MetricSnapshot[]): HealthPoint[] {
  return snapshots
    .map((snapshot) => {
      const health = computeHealth(snapshot);
      if (health.score === null) return null;

      return {
        label: formatShortDate(snapshot.snapshotDate),
        date: startOfUtcDay(snapshot.snapshotDate).toISOString(),
        score: health.score
      };
    })
    .filter((point): point is HealthPoint => point !== null);
}

export function healthDefinitionList(): { key: string; label: string; definition: string; weight: number }[] {
  return [
    { key: "triage", label: "Triage coverage", definition: definitions.triage, weight: 0.35 },
    { key: "response", label: "First response", definition: definitions.response, weight: 0.3 },
    { key: "review", label: "Review turnaround", definition: definitions.review, weight: 0.2 },
    { key: "backlog", label: "Backlog pressure", definition: definitions.backlog, weight: 0.15 }
  ];
}
