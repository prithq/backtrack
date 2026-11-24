import type {
  HealthAssessmentDto,
  HealthComponentDto,
  HealthComponentKey,
  HealthHistoryPointDto,
  HealthLabel,
  HealthMetadataDto,
  HealthWarningDto
} from "./types.js";

/**
 * Deterministic maintenance index.
 *
 * The formula is the Part 5 contract promoted from the frontend without a
 * semantic change:
 *
 *  - triage coverage   35%: share of open issues that have an assignee
 *  - first response    30%: median first issue response against a 3-day target
 *  - review turnaround 20%: median first review against a 2-day target
 *  - backlog pressure  15%: share of open issues that are not stale
 *
 * All arithmetic is integer basis points. Missing latency samples are excluded
 * and the remaining weights are renormalised; they are never replaced by an
 * estimate. "No open issues" is a valid, fully covered 100 for triage/backlog.
 */

export const HEALTH_FORMULA_VERSION = "maintenance-index/v1";

const DAY_SECONDS = 86_400;
const DAY_MS = DAY_SECONDS * 1_000;

export const FIRST_RESPONSE_TARGET_SECONDS = 3 * DAY_SECONDS;
export const FIRST_REVIEW_TARGET_SECONDS = 2 * DAY_SECONDS;
export const STALE_SNAPSHOT_AFTER_DAYS = 2;
export const MAX_HEALTH_HISTORY = 365;

const WEIGHTS: Record<HealthComponentKey, number> = {
  triage: 3_500,
  response: 3_000,
  review: 2_000,
  backlog: 1_500
};

const LABELS: { label: HealthLabel; minimumScore: number }[] = [
  { label: "Healthy", minimumScore: 80 },
  { label: "Steady", minimumScore: 60 },
  { label: "Strained", minimumScore: 40 },
  { label: "At risk", minimumScore: 0 }
];

const DEFINITIONS: Record<HealthComponentKey, string> = {
  triage: "Share of open issues that already have an assignee.",
  response:
    "Median time to a maintainer's first reply on a new issue, against a 3-day target.",
  review:
    "Median time from a ready pull request to its first substantive review, against a 2-day target.",
  backlog:
    "Share of open issues that still show activity inside the stale window."
};

const COMPONENT_LABELS: Record<HealthComponentKey, string> = {
  triage: "Triage coverage",
  response: "First response",
  review: "Review turnaround",
  backlog: "Backlog pressure"
};

export interface HealthSnapshotInput {
  openIssues: number;
  closedIssuesInPeriod: number;
  staleOpenIssues: number;
  unassignedOpenIssues: number;
  openPullRequests: number;
  draftPullRequests: number;
  staleOpenPullRequests: number;
  avgIssueFirstResponseSeconds: number | null;
  avgPullRequestFirstReviewSeconds: number | null;
  avgPullRequestMergeCycleSeconds: number | null;
  activeContributors30d: number;
  snapshotDate: Date;
  calculatedAt: Date;
}

export interface ComputedHealth {
  score: number;
  label: HealthLabel;
  components: HealthComponentDto[];
  weighted: number;
  confidence: number;
  missingSignals: HealthComponentKey[];
}

const clamp = (value: number): number => Math.max(0, Math.min(100, value));

const asCount = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;

/**
 * `100 - affected/open`, rounded to an integer. Zero open items is a complete
 * coverage result, matching the Part 5 semantics rather than an empty state.
 */
const shareScore = (open: number, affected: number): number => {
  const total = asCount(open);
  if (total === 0) return 100;
  return Math.round(clamp(100 - (asCount(affected) / total) * 100));
};

/** `100 - seconds/target`, rounded. `null` means no qualifying sample. */
const latencyScore = (
  seconds: number | null,
  targetSeconds: number
): number | null => {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  return Math.round(clamp(100 - (seconds / targetSeconds) * 100));
};

export const healthLabelFor = (score: number): HealthLabel => {
  for (const entry of LABELS) {
    if (score >= entry.minimumScore) return entry.label;
  }
  return "At risk";
};

const component = (
  key: HealthComponentKey,
  score: number | null
): HealthComponentDto => ({
  key,
  label: COMPONENT_LABELS[key],
  score,
  weight: WEIGHTS[key] / 10_000,
  weightBasisPoints: WEIGHTS[key],
  definition: DEFINITIONS[key],
  available: score !== null
});

export const computeHealth = (snapshot: HealthSnapshotInput): ComputedHealth => {
  const components: HealthComponentDto[] = [
    component("triage", shareScore(snapshot.openIssues, snapshot.unassignedOpenIssues)),
    component(
      "response",
      latencyScore(snapshot.avgIssueFirstResponseSeconds, FIRST_RESPONSE_TARGET_SECONDS)
    ),
    component(
      "review",
      latencyScore(
        snapshot.avgPullRequestFirstReviewSeconds,
        FIRST_REVIEW_TARGET_SECONDS
      )
    ),
    component("backlog", shareScore(snapshot.openIssues, snapshot.staleOpenIssues))
  ];

  const available = components.filter(
    (entry): entry is HealthComponentDto & { score: number } => entry.score !== null
  );

  const availableBasisPoints = available.reduce(
    (sum, entry) => sum + entry.weightBasisPoints,
    0
  );
  const weightedBasisPoints = available.reduce(
    (sum, entry) => sum + entry.score * entry.weightBasisPoints,
    0
  );

  const score =
    availableBasisPoints > 0
      ? Math.round(weightedBasisPoints / availableBasisPoints)
      : 0;

  return {
    score,
    label: healthLabelFor(score),
    components,
    weighted:
      availableBasisPoints > 0
        ? Number((weightedBasisPoints / 10_000).toFixed(2))
        : 0,
    confidence: Math.round((availableBasisPoints / 10_000) * 100),
    missingSignals: components
      .filter((entry) => entry.score === null)
      .map((entry) => entry.key)
  };
};

export const buildHealthAssessment = (
  snapshot: HealthSnapshotInput
): HealthAssessmentDto => {
  const computed = computeHealth(snapshot);

  return {
    score: computed.score,
    label: computed.label,
    components: computed.components,
    weighted: computed.weighted,
    confidence: computed.confidence,
    evidence: {
      openIssues: asCount(snapshot.openIssues),
      closedIssuesInPeriod: asCount(snapshot.closedIssuesInPeriod),
      staleOpenIssues: asCount(snapshot.staleOpenIssues),
      unassignedOpenIssues: asCount(snapshot.unassignedOpenIssues),
      openPullRequests: asCount(snapshot.openPullRequests),
      draftPullRequests: asCount(snapshot.draftPullRequests),
      staleOpenPullRequests: asCount(snapshot.staleOpenPullRequests),
      avgIssueFirstResponseSeconds: snapshot.avgIssueFirstResponseSeconds,
      avgPullRequestFirstReviewSeconds:
        snapshot.avgPullRequestFirstReviewSeconds,
      avgPullRequestMergeCycleSeconds: snapshot.avgPullRequestMergeCycleSeconds,
      activeContributors30d: asCount(snapshot.activeContributors30d)
    },
    snapshotDate: snapshot.snapshotDate.toISOString(),
    calculatedAt: snapshot.calculatedAt.toISOString()
  };
};

export const snapshotAgeDays = (snapshotDate: Date, now: Date): number =>
  Math.max(0, Math.floor((now.getTime() - snapshotDate.getTime()) / DAY_MS));

export const isSnapshotStale = (snapshotDate: Date, now: Date): boolean =>
  snapshotAgeDays(snapshotDate, now) > STALE_SNAPSHOT_AFTER_DAYS;

/**
 * One point per persisted snapshot. Gaps are gaps: no interpolation and no
 * synthetic dates.
 */
export const buildHealthHistoryPoint = (
  snapshot: HealthSnapshotInput
): HealthHistoryPointDto => {
  const computed = computeHealth(snapshot);

  return {
    date: snapshot.snapshotDate.toISOString(),
    label: snapshot.snapshotDate.toISOString().slice(0, 10),
    score: computed.score,
    labelText: computed.label,
    confidence: computed.confidence
  };
};

export const healthWarnings = (input: {
  hasSnapshot: boolean;
  isStale: boolean;
  missingSignals: HealthComponentKey[];
  openIssues: number;
  repositoryState: "current" | "paused" | "removed" | "never-synced";
  metadataStale: boolean;
}): HealthWarningDto[] => {
  const warnings: HealthWarningDto[] = [];

  if (!input.hasSnapshot) {
    warnings.push({
      code: "NO_SNAPSHOT",
      message:
        "No metric snapshot exists yet. Health is unavailable rather than estimated."
    });
  }

  if (input.hasSnapshot && input.isStale) {
    warnings.push({
      code: "STALE_SNAPSHOT",
      message: `The latest snapshot is older than ${STALE_SNAPSHOT_AFTER_DAYS} days. The score describes stored history, not current activity.`
    });
  }

  if (input.missingSignals.length > 0) {
    warnings.push({
      code: "PARTIAL_SIGNALS",
      message: `No sample for ${input.missingSignals.join(", ")}. The index is renormalised over the signals that exist.`
    });
  }

  if (input.hasSnapshot && input.openIssues === 0) {
    warnings.push({
      code: "EMPTY_REPOSITORY",
      message:
        "There are no open issues. Triage and backlog scores are a nominal 100 and should not be read as maintenance quality."
    });
  }

  if (input.repositoryState === "paused") {
    warnings.push({
      code: "REPOSITORY_PAUSED",
      message:
        "Repository collection is paused. Stored history remains readable and no new data is collected."
    });
  }

  if (input.repositoryState === "removed") {
    warnings.push({
      code: "REPOSITORY_REMOVED",
      message:
        "The GitHub App no longer grants access to this repository. Only stored history is available."
    });
  }

  if (input.repositoryState === "never-synced") {
    warnings.push({
      code: "NEVER_SYNCED",
      message:
        "This repository has not completed an initial synchronization. Counts may be incomplete."
    });
  }

  if (input.metadataStale) {
    warnings.push({
      code: "REPOSITORY_METADATA_STALE",
      message:
        "Repository metadata has not been reconciled recently. Names, visibility, and access may be out of date."
    });
  }

  return warnings;
};

export const healthMetadata = (): HealthMetadataDto => ({
  version: HEALTH_FORMULA_VERSION,
  weights: (["triage", "response", "review", "backlog"] as const).map((key) => ({
    key,
    weight: WEIGHTS[key] / 10_000,
    weightBasisPoints: WEIGHTS[key]
  })),
  targets: {
    firstResponseSeconds: FIRST_RESPONSE_TARGET_SECONDS,
    firstReviewSeconds: FIRST_REVIEW_TARGET_SECONDS,
    staleSnapshotAfterDays: STALE_SNAPSHOT_AFTER_DAYS
  },
  thresholds: LABELS.map((entry) => ({
    label: entry.label,
    minimumScore: entry.minimumScore
  })),
  definitions: DEFINITIONS,
  limitations: [
    "Measures responsiveness and backlog pressure, not code quality, security posture, release cadence, or maintainer wellbeing.",
    "A stale snapshot describes stored history; it is not a live reading.",
    "Missing latency samples lower confidence; they are never replaced by an estimate.",
    "An empty repository receives a nominal 100 for triage and backlog; read it with the evidence counts.",
    "The index is deterministic and reproducible from one metric snapshot."
  ]
});
