import { actionsForPermissions, type InstallationPermissions } from "@backtrack/github";
import {
  computeAttention,
  type AttentionItemDto,
  type AttentionReasonCode,
  type AttentionSeverity
} from "@backtrack/shared";
import type { Prisma } from "@backtrack/database";

import { buildActionCapabilities } from "../actions/service.js";
import type { ActionCapabilitiesDto, LocalTargetState } from "../actions/policy.js";
import { compareInboxItems, rankReason, sectionForSeverity } from "./ranking.js";
import type {
  InboxItemDto,
  InboxReasonDto,
  InboxRepositoryOptionDto
} from "./types.js";

export const INBOX_SCAN_LIMIT = 1_000;
const DAY_MS = 86_400_000;

export type RepositorySource = Prisma.RepositoryGetPayload<{
  select: {
    id: true;
    name: true;
    fullName: true;
    availability: true;
    isActive: true;
    isArchived: true;
    installation: {
      select: {
        status: true;
        deletedAt: true;
        permissions: true;
        permissionsUpdatedAt: true;
      };
    };
  };
}>;

export const repositorySelect = {
  id: true,
  name: true,
  fullName: true,
  availability: true,
  isActive: true,
  isArchived: true,
  installation: {
    select: {
      status: true,
      deletedAt: true,
      permissions: true,
      permissionsUpdatedAt: true
    }
  }
} as const;

export const issueSelect = {
  id: true,
  number: true,
  title: true,
  state: true,
  htmlUrl: true,
  repositoryId: true,
  remoteCreatedAt: true,
  remoteUpdatedAt: true,
  assignees: { select: { actor: { select: { login: true } } } },
  labels: { select: { label: { select: { name: true } } } }
} as const;

export const pullSelect = {
  id: true,
  repositoryId: true,
  state: true,
  draft: true,
  htmlUrl: true,
  remoteCreatedAt: true,
  remoteUpdatedAt: true,
  issue: {
    select: {
      id: true,
      number: true,
      title: true,
      assignees: { select: { actor: { select: { login: true } } } },
      labels: { select: { label: { select: { name: true } } } }
    }
  }
} as const;

export type IssueSource = Prisma.IssueGetPayload<{ select: typeof issueSelect }>;
export type PullSource = Prisma.PullRequestGetPayload<{ select: typeof pullSelect }>;

export interface InboxSource {
  repositories: RepositorySource[];
  issues: IssueSource[];
  pulls: PullSource[];
}

const reasonSeverity = (
  code: AttentionReasonCode,
  ageDays: number
): AttentionSeverity => {
  switch (code) {
    case "security_label":
      return "now";
    case "unassigned":
      return ageDays >= 30 ? "now" : "soon";
    case "waiting_review":
      return ageDays >= 14 ? "now" : "soon";
    case "stale_activity":
    case "stale_draft":
      return "watch";
  }
};

const reasonThreshold = (code: AttentionReasonCode, severity: AttentionSeverity): number => {
  switch (code) {
    case "security_label":
      return 7;
    case "unassigned":
      return severity === "now" ? 30 : 14;
    case "waiting_review":
      return severity === "now" ? 14 : 7;
    case "stale_activity":
      return 60;
    case "stale_draft":
      return 30;
  }
};

const reasonMessage = (
  code: AttentionReasonCode,
  ageDays: number,
  idleDays: number
): string => {
  switch (code) {
    case "security_label":
      return `Security label, ${ageDays} days open`;
    case "unassigned":
      return `Unassigned for ${ageDays} days`;
    case "waiting_review":
      return `Waiting ${ageDays} days for review`;
    case "stale_activity":
      return `No activity for ${idleDays} days`;
    case "stale_draft":
      return `Draft open for ${ageDays} days`;
  }
};

/** Expands the matched rules into factual, individually-readable evidence. */
const reasonDetails = (
  item: AttentionItemDto,
  remoteUpdatedAt: Date,
  now: Date
): InboxReasonDto[] => {
  const idleDays = Math.max(
    0,
    Math.floor((now.getTime() - remoteUpdatedAt.getTime()) / DAY_MS)
  );

  return item.matchedRules
    .map((code): InboxReasonDto => {
      const severity = reasonSeverity(code, item.ageDays);
      const primary = code === item.reason.code;
      return {
        code,
        severity,
        message: primary
          ? item.reason.message
          : reasonMessage(code, item.ageDays, idleDays),
        observedDays:
          code === "stale_activity"
            ? idleDays
            : primary
              ? item.reason.observedDays
              : item.ageDays,
        thresholdDays: primary ? item.reason.thresholdDays : reasonThreshold(code, severity)
      };
    })
    .sort(rankReason);
};

/** One primary action, phrased as the next useful decision. */
export const suggestedAction = (item: AttentionItemDto): {
  code: string;
  label: string;
  href: string | null;
} => {
  switch (item.reason.code) {
    case "security_label":
      return {
        code: "review_security",
        label: "Review security issue",
        href: item.htmlUrl
      };
    case "unassigned":
      return { code: "find_owner", label: "Find an owner", href: item.htmlUrl };
    case "waiting_review":
      return {
        code: "review_pull",
        label: "Review pull request",
        href: item.htmlUrl
      };
    case "stale_activity":
      return { code: "review_stale", label: "Review stale issue", href: item.htmlUrl };
    case "stale_draft":
      return { code: "review_draft", label: "Review draft", href: item.htmlUrl };
  }
};

const localState = (state: string): LocalTargetState =>
  state === "MERGED" ? "merged" : state === "CLOSED" ? "closed" : "open";

const mergeReasons = (existing: InboxReasonDto[], incoming: InboxReasonDto[]) => {
  const byCode = new Map<AttentionReasonCode, InboxReasonDto>();
  for (const reason of [...existing, ...incoming]) {
    const current = byCode.get(reason.code);
    if (
      !current ||
      rankReason(reason, current) < 0
    ) {
      byCode.set(reason.code, reason);
    }
  }
  return [...byCode.values()].sort(rankReason);
};

/**
 * Builds one inbox item per conversation from the existing attention reading.
 * Pull-request attention is keyed by the PR row, while the inbox's stable
 * workflow identity is the shared Issue row, so a defer/dismiss never splits a
 * pull request from the conversation it belongs to.
 */
export const buildInboxItems = (
  source: InboxSource,
  now: Date
): InboxItemDto[] => {
  const repositories = new Map(
    source.repositories.map((repository) => [repository.id, repository])
  );
  const issues = new Map(source.issues.map((issue) => [issue.id, issue]));
  const pulls = new Map(source.pulls.map((pull) => [pull.id, pull]));

  const attention = computeAttention({
    repositories: new Map(
      source.repositories.map((repository) => [
        repository.id,
        { id: repository.id, name: repository.name, fullName: repository.fullName }
      ])
    ),
    issues: source.issues.map((issue) => ({
      repositoryId: issue.repositoryId,
      issue: {
        ...issue,
        assignees: issue.assignees.map((entry) => ({ login: entry.actor.login })),
        labels: issue.labels.map((entry) => ({ name: entry.label.name }))
      }
    })),
    pulls: source.pulls.map((pull) => ({
      repositoryId: pull.repositoryId,
      pull: {
        id: pull.id,
        number: pull.issue.number,
        title: pull.issue.title,
        htmlUrl: pull.htmlUrl,
        state: pull.state,
        draft: pull.draft,
        remoteCreatedAt: pull.remoteCreatedAt,
        labels: pull.issue.labels.map((entry) => ({ name: entry.label.name }))
      }
    })),
    now
  });

  const items = new Map<string, InboxItemDto>();

  for (const attentionItem of attention) {
    const repository = repositories.get(attentionItem.repository.id);
    if (!repository) continue;

    const issue = attentionItem.kind === "issue" ? issues.get(attentionItem.id) : undefined;
    const pull = attentionItem.kind === "pull" ? pulls.get(attentionItem.id) : undefined;
    if (!issue && !pull) continue;

    const conversation = issue ?? pull!.issue;
    const assignees = conversation.assignees.map((entry) => entry.actor.login);
    const labels = conversation.labels.map((entry) => entry.label.name);
    const remoteUpdatedAt = issue?.remoteUpdatedAt ?? pull!.remoteUpdatedAt;
    const reasons = reasonDetails(attentionItem, remoteUpdatedAt, now);
    const id = conversation.id;

    const candidate: InboxItemDto = {
      id,
      kind: attentionItem.kind,
      number: attentionItem.number,
      title: attentionItem.title,
      htmlUrl: attentionItem.htmlUrl,
      repository: {
        id: repository.id,
        name: repository.name,
        fullName: repository.fullName,
        availability: repository.availability,
        isActive: repository.isActive,
        isArchived: repository.isArchived,
        installationStatus: repository.installation.status
      },
      section: sectionForSeverity(attentionItem.severity),
      severity: attentionItem.severity,
      reason: attentionItem.reason,
      reasons,
      ageDays: attentionItem.ageDays,
      assignee: assignees[0] ?? null,
      assignees,
      labels,
      state: localState(issue?.state ?? pull!.state),
      remoteUpdatedAt: remoteUpdatedAt.toISOString(),
      suggestedAction: suggestedAction(attentionItem),
      signals: [],
      workflow: {
        state: "active",
        deferUntil: null,
        dismissedReason: null,
        updatedAt: null
      }
    };

    const existing = items.get(id);
    if (!existing) {
      items.set(id, candidate);
      continue;
    }

    // Defensive merge: the same conversation can only appear once, but if the
    // attention input ever gains a second signal key we keep the stronger item
    // and preserve every reason rather than dropping evidence.
    items.set(id, {
      ...existing,
      severity:
        rankReason(candidate.reasons[0]!, existing.reasons[0]!) <= 0
          ? candidate.severity
          : existing.severity,
      reasons: mergeReasons(existing.reasons, candidate.reasons)
    });
  }

  return [...items.values()].sort(compareInboxItems);
};

const storedPermissions = (value: unknown): InstallationPermissions | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string"
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
};

/** Uses the exact action permission mapping without a network call per repo. */
export const inboxCapabilities = (
  repositories: RepositorySource[],
  now: Date
): Record<string, ActionCapabilitiesDto> =>
  Object.fromEntries(
    repositories.map((repository) => {
      const permissions = storedPermissions(repository.installation.permissions);
      const updatedAt = repository.installation.permissionsUpdatedAt;
      const stale = !updatedAt || now.getTime() - updatedAt.getTime() > 5 * 60_000;
      const capabilities = buildActionCapabilities(repository, {
        permissions,
        updatedAt,
        stale
      });
      // The action endpoint revalidates permissions before recording a write;
      // the stored snapshot is sufficient to open a confirmation honestly.
      const allowed = new Set(actionsForPermissions(permissions).map((entry) => entry.action));
      capabilities.actions = capabilities.actions.map((entry) => ({
        ...entry,
        available: allowed.has(entry.action) && entry.available
      }));
      return [repository.id, capabilities];
    })
  );

export const repositoryOptions = (
  repositories: RepositorySource[]
): InboxRepositoryOptionDto[] =>
  repositories.map((repository) => ({
    id: repository.id,
    name: repository.name,
    fullName: repository.fullName,
    isActive: repository.isActive,
    availability: repository.availability
  }));
