import assert from "node:assert/strict";
import test from "node:test";

import type { MetricSnapshot } from "./api/types";
import { computeHealth, computeHealthHistory, healthLabel } from "./health";
import { formatDuration } from "./format";
import { formatRelativeTime } from "./dates";

function snapshot(overrides: Partial<MetricSnapshot> = {}): MetricSnapshot {
  return {
    id: "metric_1",
    organizationId: "org_1",
    repositoryId: "repo_1",
    snapshotDate: "2026-11-20T00:00:00.000Z",
    window: "30d",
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
    contributorActivityDistribution: null,
    calculatedAt: "2026-11-20T00:00:00.000Z",
    ...overrides
  };
}

test("health is a weighted, rounded derivation of the snapshot", () => {
  const health = computeHealth(snapshot());

  assert.equal(health.components[0]!.score, 75);
  assert.equal(health.components[1]!.score, 50);
  assert.equal(health.components[2]!.score, 50);
  assert.equal(health.components[3]!.score, 80);
  assert.equal(health.score, 63);
  assert.equal(health.label, "Steady");
  assert.equal(health.confidence, 100);
});

test("missing samples are excluded and weights are renormalised", () => {
  const health = computeHealth(snapshot({ avgPullRequestFirstReviewSeconds: null }));

  assert.equal(health.components[2]!.score, null);
  assert.equal(health.confidence, 80);
  assert.equal(health.score, 67);
});

test("an empty backlog is fully healthy, not undefined", () => {
  const health = computeHealth(
    snapshot({ openIssues: 0, staleOpenIssues: 0, unassignedOpenIssues: 0 })
  );

  assert.equal(health.components[0]!.score, 100);
  assert.equal(health.components[3]!.score, 100);
  assert.equal(health.score, 75);
});

test("health labels use fixed thresholds", () => {
  assert.equal(healthLabel(80), "Healthy");
  assert.equal(healthLabel(79), "Steady");
  assert.equal(healthLabel(60), "Steady");
  assert.equal(healthLabel(59), "Strained");
  assert.equal(healthLabel(39), "At risk");
  assert.equal(healthLabel(null), null);
});

test("history keeps one point per snapshot with data and skips empty ones", () => {
  const points = computeHealthHistory([
    snapshot({ id: "a", snapshotDate: "2026-11-18T00:00:00.000Z" }),
    snapshot({
      id: "b",
      snapshotDate: "2026-11-19T00:00:00.000Z",
      openIssues: 0,
      staleOpenIssues: 0,
      unassignedOpenIssues: 0
    })
  ]);

  assert.equal(points.length, 2);
  assert.deepEqual(
    points.map((point) => point.score),
    [63, 75]
  );
});

test("durations are formatted at hour and day boundaries", () => {
  assert.equal(formatDuration(30), "30s");
  assert.equal(formatDuration(90), "2m");
  assert.equal(formatDuration(3_600), "1h 0m");
  assert.equal(formatDuration(90_000), "1d 1h");
});

test("relative time never returns a negative age", () => {
  const now = new Date("2026-11-23T12:00:00.000Z").getTime();
  assert.equal(formatRelativeTime("2026-11-23T11:00:00.000Z", now), "1 hour ago");
  assert.equal(formatRelativeTime("2026-11-26T12:00:00.000Z", now), "just now");
  assert.equal(formatRelativeTime(null, now), "Never");
});
