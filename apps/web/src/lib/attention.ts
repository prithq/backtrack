import type { IssueListItem, PullRequestListItem, Repository } from "./api/types";
import { ageInDays } from "./dates";

/**
 * Deterministic attention ranking.
 *
 * There is no attention endpoint. These rules are intentionally small,
 * explainable, and derived only from persisted GitHub fields:
 *
 *  - a security-labelled issue that has sat for a week needs a decision;
 *  - an unassigned issue older than two weeks is waiting for an owner;
 *  - a ready pull request older than a week is waiting for review;
 *  - an issue with no update for 60 days is drifting;
 *  - a draft open for 30 days is a stalled intention.
 *
 * An item receives at most one reason: the strongest match wins. Sorting is
 * severity, then age. The UI prints the reason, so the ranking never relies on
 * colour alone.
 */

export type AttentionSeverity = "now" | "soon" | "watch";
export type AttentionKind = "issue" | "pull";

export interface AttentionItem {
  id: string;
  kind: AttentionKind;
  number: number;
  title: string;
  htmlUrl: string;
  repositoryId: string;
  repositoryName: string;
  repositoryFullName: string;
  ageDays: number;
  reason: string;
  severity: AttentionSeverity;
  assignee: string | null;
  label: string | null;
}

const severityRank: Record<AttentionSeverity, number> = { now: 0, soon: 1, watch: 2 };

const securityLabels = ["security", "vulnerability", "cve"];

function hasSecurityLabel(issue: IssueListItem): boolean {
  return issue.labels.some((entry) =>
    securityLabels.includes(entry.label.name.toLowerCase())
  );
}

function issueAttention(
  issue: IssueListItem,
  repository: Repository,
  now: number
): AttentionItem | null {
  if (issue.state !== "OPEN") return null;

  const age = ageInDays(issue.remoteCreatedAt, now);
  const idle = ageInDays(issue.remoteUpdatedAt, now);
  const unassigned = issue.assignees.length === 0;
  const assignee = issue.assignees[0]?.actor.login ?? null;
  const label = issue.labels[0]?.label.name ?? null;

  let severity: AttentionSeverity | null = null;
  let reason: string | null = null;

  if (hasSecurityLabel(issue) && age >= 7) {
    severity = "now";
    reason = "Security label, no decision";
  } else if (unassigned && age >= 14) {
    severity = age >= 30 ? "now" : "soon";
    reason = `Unassigned for ${age} days`;
  } else if (idle >= 60) {
    severity = "watch";
    reason = `No activity for ${idle} days`;
  }

  if (!severity || !reason) return null;

  return {
    id: issue.id,
    kind: "issue",
    number: issue.number,
    title: issue.title,
    htmlUrl: issue.htmlUrl,
    repositoryId: repository.id,
    repositoryName: repository.name,
    repositoryFullName: repository.fullName,
    ageDays: age,
    reason,
    severity,
    assignee,
    label
  };
}

function pullAttention(
  pull: PullRequestListItem,
  repository: Repository,
  now: number
): AttentionItem | null {
  if (pull.state !== "OPEN") return null;

  const age = ageInDays(pull.remoteCreatedAt, now);

  let severity: AttentionSeverity | null = null;
  let reason: string | null = null;

  if (!pull.draft && age >= 7) {
    severity = age >= 14 ? "now" : "soon";
    reason = `Waiting ${age} days for review`;
  } else if (pull.draft && age >= 30) {
    severity = "watch";
    reason = `Draft open for ${age} days`;
  }

  if (!severity || !reason) return null;

  return {
    id: pull.id,
    kind: "pull",
    number: pull.issue.number,
    title: pull.issue.title,
    htmlUrl: pull.htmlUrl,
    repositoryId: repository.id,
    repositoryName: repository.name,
    repositoryFullName: repository.fullName,
    ageDays: age,
    reason,
    severity,
    assignee: null,
    label: pull.issue.labels[0]?.label.name ?? null
  };
}

export function buildAttention(
  repository: Repository,
  issues: IssueListItem[],
  pulls: PullRequestListItem[],
  now = Date.now()
): AttentionItem[] {
  return [
    ...issues.map((issue) => issueAttention(issue, repository, now)),
    ...pulls.map((pull) => pullAttention(pull, repository, now))
  ]
    .filter((item): item is AttentionItem => item !== null)
    .sort(
      (a, b) =>
        severityRank[a.severity] - severityRank[b.severity] || b.ageDays - a.ageDays
    );
}

export function mergeAttention(items: AttentionItem[]): AttentionItem[] {
  return [...items].sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] || b.ageDays - a.ageDays
  );
}

export function attentionCounts(items: AttentionItem[]): Record<AttentionSeverity, number> {
  return {
    now: items.filter((item) => item.severity === "now").length,
    soon: items.filter((item) => item.severity === "soon").length,
    watch: items.filter((item) => item.severity === "watch").length
  };
}
