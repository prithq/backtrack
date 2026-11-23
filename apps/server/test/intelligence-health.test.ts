import assert from "node:assert/strict";
import test from "node:test";

import {
  buildHealthAssessment,
  buildHealthHistoryPoint,
  computeHealth,
  healthLabelFor,
  healthMetadata,
  healthWarnings,
  isSnapshotStale,
  snapshotAgeDays,
  STALE_SNAPSHOT_AFTER_DAYS,
  type HealthSnapshotInput
} from "../src/intelligence/health.js";

const DAY = 86_400_000;

const snapshot = (
  overrides: Partial<HealthSnapshotInput> = {}
): HealthSnapshotInput => ({
  openIssues: 100,
  closedIssuesInPeriod: 10,
  staleOpenIssues: 20,
  unassignedOpenIssues: 25,
  openPullRequests: 8,
  draftPullRequests: 1,
  staleOpenPullRequests: 2,
  avgIssueFirstResponseSeconds: 129_600,
  avgPullRequestFirstReviewSeconds: 86_400,
  avgPullRequestMergeCycleSeconds: 259_200,
  activeContributors30d: 8,
  snapshotDate: new Date("2026-11-20T00:00:00.000Z"),
  calculatedAt: new Date("2026-11-20T00:00:00.000Z"),
  ...overrides
});

test("health preserves the Part 5 weighted formula", () => {
  const health = computeHealth(snapshot());

  assert.deepEqual(
    health.components.map((component) => component.score),
    [75, 50, 50, 80]
  );
  assert.equal(health.score, 63);
  assert.equal(health.label, "Steady");
  assert.equal(health.confidence, 100);
  assert.equal(health.weighted, 63.25);
  assert.deepEqual(health.missingSignals, []);
});

test("missing latency samples are excluded and weights renormalised", () => {
  const health = computeHealth(snapshot({ avgPullRequestFirstReviewSeconds: null }));

  assert.equal(health.components[2]!.score, null);
  assert.equal(health.components[2]!.available, false);
  assert.equal(health.confidence, 80);
  assert.equal(health.score, 67);
  assert.deepEqual(health.missingSignals, ["review"]);
});

test("multiple missing samples keep a deterministic normalisation", () => {
  const health = computeHealth(
    snapshot({
      avgIssueFirstResponseSeconds: null,
      avgPullRequestFirstReviewSeconds: null
    })
  );

  // triage 75 at 35%, backlog 80 at 15%.
  assert.equal(health.confidence, 50);
  assert.equal(health.score, Math.round((75 * 3500 + 80 * 1500) / 5000));
});

test("an empty backlog is a nominal 100, not an empty health state", () => {
  const health = computeHealth(
    snapshot({ openIssues: 0, staleOpenIssues: 0, unassignedOpenIssues: 0 })
  );

  assert.equal(health.components[0]!.score, 100);
  assert.equal(health.components[3]!.score, 100);
  assert.equal(health.score, 75);
  assert.equal(health.confidence, 100);
});

test("integer basis points avoid floating-point drift", () => {
  const health = computeHealth(
    snapshot({
      openIssues: 3,
      unassignedOpenIssues: 1,
      staleOpenIssues: 1,
      avgIssueFirstResponseSeconds: 1,
      avgPullRequestFirstReviewSeconds: 1
    })
  );

  // 67, 100, 100, 67 => weighted 83.50, rounded 84.
  assert.equal(health.score, 84);
  assert.equal(health.weighted, 83.5);
  for (const component of health.components) {
    assert.equal(Number.isInteger(component.score), true);
  }
});

test("labels use fixed inclusive thresholds", () => {
  assert.equal(healthLabelFor(100), "Healthy");
  assert.equal(healthLabelFor(80), "Healthy");
  assert.equal(healthLabelFor(79), "Steady");
  assert.equal(healthLabelFor(60), "Steady");
  assert.equal(healthLabelFor(59), "Strained");
  assert.equal(healthLabelFor(40), "Strained");
  assert.equal(healthLabelFor(39), "At risk");
  assert.equal(healthLabelFor(0), "At risk");
});

test("snapshot staleness and age are explicit", () => {
  const now = new Date("2026-11-23T12:00:00.000Z");
  const fresh = new Date("2026-11-23T00:00:00.000Z");
  const stale = new Date(now.getTime() - (STALE_SNAPSHOT_AFTER_DAYS + 1) * DAY);

  assert.equal(snapshotAgeDays(fresh, now), 0);
  assert.equal(isSnapshotStale(fresh, now), false);
  assert.equal(isSnapshotStale(stale, now), true);
});

test("assessment evidence mirrors the snapshot without extra calculation", () => {
  const assessment = buildHealthAssessment(snapshot());

  assert.equal(assessment.evidence.openIssues, 100);
  assert.equal(assessment.evidence.unassignedOpenIssues, 25);
  assert.equal(assessment.evidence.activeContributors30d, 8);
  assert.equal(assessment.snapshotDate, "2026-11-20T00:00:00.000Z");
  assert.equal(assessment.calculatedAt, "2026-11-20T00:00:00.000Z");
});

test("history points use the snapshot date and carry label confidence", () => {
  const point = buildHealthHistoryPoint(snapshot());

  assert.equal(point.date, "2026-11-20T00:00:00.000Z");
  assert.equal(point.label, "2026-11-20");
  assert.equal(point.score, 63);
  assert.equal(point.labelText, "Steady");
  assert.equal(point.confidence, 100);
});

test("warnings explain missing, stale, partial, empty, and paused state", () => {
  const warnings = healthWarnings({
    hasSnapshot: true,
    isStale: true,
    missingSignals: ["review"],
    openIssues: 0,
    repositoryState: "paused",
    metadataStale: true
  });

  assert.deepEqual(
    new Set(warnings.map((warning) => warning.code)),
    new Set([
      "STALE_SNAPSHOT",
      "PARTIAL_SIGNALS",
      "EMPTY_REPOSITORY",
      "REPOSITORY_PAUSED",
      "REPOSITORY_METADATA_STALE"
    ])
  );

  const empty = healthWarnings({
    hasSnapshot: false,
    isStale: false,
    missingSignals: [],
    openIssues: 0,
    repositoryState: "never-synced",
    metadataStale: false
  });

  assert.deepEqual(
    new Set(empty.map((warning) => warning.code)),
    new Set(["NO_SNAPSHOT", "NEVER_SYNCED"])
  );
});

test("metadata is complete and weights total 100 percent", () => {
  const metadata = healthMetadata();

  assert.equal(metadata.weights.length, 4);
  assert.equal(
    metadata.weights.reduce((sum, entry) => sum + entry.weightBasisPoints, 0),
    10_000
  );
  assert.deepEqual(
    metadata.thresholds.map((entry) => entry.label),
    ["Healthy", "Steady", "Strained", "At risk"]
  );
  assert.ok(metadata.limitations.length >= 4);
  assert.equal(
    metadata.targets.staleSnapshotAfterDays,
    STALE_SNAPSHOT_AFTER_DAYS
  );
});
