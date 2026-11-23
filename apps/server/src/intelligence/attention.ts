import type {
  AttentionItemDto,
  AttentionKind,
  AttentionReasonCode,
  AttentionRuleDto,
  AttentionSeverity,
  AttentionSummaryDto
} from "./types.js";

/**
 * Deterministic attention rules.
 *
 * The Part 5 rules are promoted verbatim:
 *  - a security-labelled issue older than 7 days is "now";
 *  - an unassigned issue is "soon" at 14 days and "now" at 30;
 *  - a ready pull request is "soon" at 7 days and "now" at 14;
 *  - an issue idle for 60 days is "watch";
 *  - a draft open for 30 days is "watch".
 *
 * Each item reports every rule that matched. The primary reason is the
 * strongest match; the text is factual and never suggests a disposition.
 */

const DAY_MS = 86_400_000;

const SEVERITY_RANK: Record<AttentionSeverity, number> = {
  now: 0,
  soon: 1,
  watch: 2
};

const SECURITY_LABELS = new Set(["security", "vulnerability", "cve"]);

export interface AttentionIssueInput {
  id: string;
  number: number;
  title: string;
  htmlUrl: string;
  state: string;
  remoteCreatedAt: Date;
  remoteUpdatedAt: Date;
  assignees: { login: string }[];
  labels: { name: string }[];
}

export interface AttentionPullInput {
  id: string;
  number: number;
  title: string;
  htmlUrl: string;
  state: string;
  draft: boolean;
  remoteCreatedAt: Date;
  labels: { name: string }[];
}

export interface AttentionRepositoryInput {
  id: string;
  name: string;
  fullName: string;
}

interface RuleMatch {
  code: AttentionReasonCode;
  severity: AttentionSeverity;
  message: string;
  observedDays: number;
  thresholdDays: number;
}

const ageInDays = (value: Date, now: Date): number | null => {
  const timestamp = value.getTime();
  if (!Number.isFinite(timestamp)) return null;
  return Math.max(0, Math.floor((now.getTime() - timestamp) / DAY_MS));
};

const rule = (
  input: Omit<AttentionRuleDto, "thresholdDays"> & { thresholdDays: number }
): AttentionRuleDto => input;

export const attentionRules = (): AttentionRuleDto[] => [
  rule({
    code: "security_label",
    severity: "now",
    thresholdDays: 7,
    appliesTo: "issue",
    description:
      "An open issue carrying a security, vulnerability, or CVE label after 7 days."
  }),
  rule({
    code: "unassigned",
    severity: "soon",
    thresholdDays: 14,
    appliesTo: "issue",
    description:
      "An open issue with no assignee for 14 days. At 30 days it escalates to now."
  }),
  rule({
    code: "waiting_review",
    severity: "soon",
    thresholdDays: 7,
    appliesTo: "pull",
    description:
      "A ready pull request with no merge or close after 7 days. At 14 days it escalates to now."
  }),
  rule({
    code: "stale_activity",
    severity: "watch",
    thresholdDays: 60,
    appliesTo: "issue",
    description:
      "An open issue with no update for 60 days, regardless of assignee."
  }),
  rule({
    code: "stale_draft",
    severity: "watch",
    thresholdDays: 30,
    appliesTo: "pull",
    description: "A draft pull request open for 30 days."
  })
];

const issueMatches = (
  issue: AttentionIssueInput,
  now: Date
): RuleMatch[] => {
  if (issue.state !== "OPEN") return [];

  const age = ageInDays(issue.remoteCreatedAt, now);
  const idle = ageInDays(issue.remoteUpdatedAt, now);
  if (age === null || idle === null) return [];

  const matches: RuleMatch[] = [];
  const hasSecurityLabel = issue.labels.some((entry) =>
    SECURITY_LABELS.has(entry.name.toLowerCase())
  );

  if (hasSecurityLabel && age >= 7) {
    matches.push({
      code: "security_label",
      severity: "now",
      message: "Security label, no decision",
      observedDays: age,
      thresholdDays: 7
    });
  }

  if (issue.assignees.length === 0 && age >= 14) {
    const severity: AttentionSeverity = age >= 30 ? "now" : "soon";
    matches.push({
      code: "unassigned",
      severity,
      message: `Unassigned for ${age} days`,
      observedDays: age,
      thresholdDays: severity === "now" ? 30 : 14
    });
  }

  if (idle >= 60) {
    matches.push({
      code: "stale_activity",
      severity: "watch",
      message: `No activity for ${idle} days`,
      observedDays: idle,
      thresholdDays: 60
    });
  }

  return matches;
};

const pullMatches = (
  pull: AttentionPullInput,
  now: Date
): RuleMatch[] => {
  if (pull.state !== "OPEN") return [];

  const age = ageInDays(pull.remoteCreatedAt, now);
  if (age === null) return [];

  if (!pull.draft && age >= 7) {
    const severity: AttentionSeverity = age >= 14 ? "now" : "soon";
    return [
      {
        code: "waiting_review",
        severity,
        message: `Waiting ${age} days for review`,
        observedDays: age,
        thresholdDays: severity === "now" ? 14 : 7
      }
    ];
  }

  if (pull.draft && age >= 30) {
    return [
      {
        code: "stale_draft",
        severity: "watch",
        message: `Draft open for ${age} days`,
        observedDays: age,
        thresholdDays: 30
      }
    ];
  }

  return [];
};

const strongest = (matches: RuleMatch[]): RuleMatch =>
  [...matches].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      b.observedDays - a.observedDays ||
      a.code.localeCompare(b.code)
  )[0]!;

const toItem = (
  matches: RuleMatch[],
  base: {
    id: string;
    kind: AttentionKind;
    number: number;
    title: string;
    htmlUrl: string;
    repository: AttentionRepositoryInput;
    ageDays: number;
    assignee: string | null;
    label: string | null;
  }
): AttentionItemDto | null => {
  if (matches.length === 0) return null;

  const primary = strongest(matches);

  return {
    id: base.id,
    kind: base.kind,
    number: base.number,
    title: base.title,
    htmlUrl: base.htmlUrl,
    repository: {
      id: base.repository.id,
      name: base.repository.name,
      fullName: base.repository.fullName
    },
    ageDays: base.ageDays,
    severity: primary.severity,
    reason: {
      code: primary.code,
      message: primary.message,
      observedDays: primary.observedDays,
      thresholdDays: primary.thresholdDays
    },
    matchedRules: [...new Set(matches.map((match) => match.code))],
    assignee: base.assignee,
    label: base.label
  };
};

export const computeAttention = (input: {
  repositories: Map<string, AttentionRepositoryInput>;
  issues: { repositoryId: string; issue: AttentionIssueInput }[];
  pulls: { repositoryId: string; pull: AttentionPullInput }[];
  now: Date;
}): AttentionItemDto[] => {
  const items = new Map<string, AttentionItemDto>();

  for (const { repositoryId, issue } of input.issues) {
    const repository = input.repositories.get(repositoryId);
    if (!repository) continue;

    const matches = issueMatches(issue, input.now);
    const age = ageInDays(issue.remoteCreatedAt, input.now) ?? 0;

    const item = toItem(matches, {
      id: issue.id,
      kind: "issue",
      number: issue.number,
      title: issue.title,
      htmlUrl: issue.htmlUrl,
      repository,
      ageDays: age,
      assignee: issue.assignees[0]?.login ?? null,
      label: issue.labels[0]?.name ?? null
    });

    if (item && !items.has(`issue:${item.id}`)) {
      items.set(`issue:${item.id}`, item);
    }
  }

  for (const { repositoryId, pull } of input.pulls) {
    const repository = input.repositories.get(repositoryId);
    if (!repository) continue;

    const matches = pullMatches(pull, input.now);
    const age = ageInDays(pull.remoteCreatedAt, input.now) ?? 0;

    const item = toItem(matches, {
      id: pull.id,
      kind: "pull",
      number: pull.number,
      title: pull.title,
      htmlUrl: pull.htmlUrl,
      repository,
      ageDays: age,
      assignee: null,
      label: pull.labels[0]?.name ?? null
    });

    if (item && !items.has(`pull:${item.id}`)) {
      items.set(`pull:${item.id}`, item);
    }
  }

  return [...items.values()].sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      b.ageDays - a.ageDays ||
      (a.kind === b.kind ? 0 : a.kind === "issue" ? -1 : 1) ||
      a.repository.fullName.localeCompare(b.repository.fullName) ||
      a.number - b.number ||
      a.id.localeCompare(b.id)
  );
};

export const summarizeAttention = (
  items: AttentionItemDto[],
  returned = items.length
): AttentionSummaryDto => ({
  total: items.length,
  returned,
  now: items.filter((item) => item.severity === "now").length,
  soon: items.filter((item) => item.severity === "soon").length,
  watch: items.filter((item) => item.severity === "watch").length,
  issues: items.filter((item) => item.kind === "issue").length,
  pulls: items.filter((item) => item.kind === "pull").length,
  repositories: new Set(items.map((item) => item.repository.id)).size
});
