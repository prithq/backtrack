import { createHash } from "node:crypto";
import type { AccessTransaction } from "../repository-access.js";
import type { CareFinding, FocusView } from "@backtrack/shared";
import { buildInboxItems, repositorySelect, issueSelect, pullSelect } from "./source.js";
import { applyWorkflow, compareInboxItems } from "./ranking.js";

const projectsLimit = 100;
const resourceLimit = 500;
const day = 86_400_000;
const steps = {
  security: "Check the security label and identify the appropriate response channel.",
  unassigned: "Check whether someone can take ownership or clarify the next step.",
  "requested-review": "Check the latest review requests and coordinate a reviewer.",
  inactive: "Check whether the issue is still reproducible and needs a response.",
  draft: "Check whether the author needs help moving this draft forward."
};

export function planCare(findings: CareFinding[]) {
  const ordered = [...findings].sort(compareInboxItems);
  const unique = new Map<string, CareFinding>();
  for (const item of ordered) if (!unique.has(item.id)) unique.set(item.id, item);
  const active = [...unique.values()];
  const selected = active.slice(0, 5);
  const byOpening = active.slice().sort((a, b) => a.openedAt.localeCompare(b.openedAt));
  const bands: FocusView["bands"] = [0, 0, 0];
  for (const item of active) bands[item.ageDays < 14 ? 0 : item.ageDays < 30 ? 1 : 2]++;
  return {
    selected,
    unique,
    summary: {
      outstanding: active.length,
      selected: selected.length,
      selectedProjects: new Set(selected.map((i) => i.repository.id)).size,
      requested: active.filter((i) => i.finding === "requested-review").length,
      unassigned: active.filter((i) => i.reasons.includes("unassigned")).length,
      oldest: byOpening[0],
      oldestReview: byOpening.find((i) => i.finding === "requested-review"),
      bands
    }
  };
}

export const careRepository = {
  isActive: true,
  isArchived: false,
  availability: "AVAILABLE",
  installation: { status: "ACTIVE", deletedAt: null }
} as const;

export async function readCare(
  tx: AccessTransaction,
  organizationId: string,
  userId: string,
  repositoryId: string | null,
  now: Date
) {
  const rows = await tx.repository.findMany({
    where: {
      organizationId,
      id: repositoryId ?? undefined,
      ...careRepository
    },
    orderBy: { id: "asc" },
    take: projectsLimit + 1,
    select: { ...repositorySelect, lastSuccessfulSyncAt: true }
  });
  const repositories = rows.slice(0, projectsLimit);
  const open = {
    organizationId,
    repositoryId: { in: repositories.map((r) => r.id) },
    deletedAt: null,
    state: "OPEN" as const
  };
  const scan = {
    take: resourceLimit + 1,
    orderBy: [{ remoteCreatedAt: "asc" as const }, { id: "asc" as const }]
  };
  const issues = await tx.issue.findMany({
    ...scan,
    where: { ...open, pullRequest: { is: null } },
    select: issueSelect
  });
  const pulls = await tx.pullRequest.findMany({
    ...scan,
    where: { ...open, merged: false, issue: open },
    select: {
      ...pullSelect,
      issue: { select: { ...pullSelect.issue.select, repositoryId: true, remoteUpdatedAt: true } },
      reviewDirty: true,
      reviewSyncedAt: true,
      requestedReviewers: { select: { id: true }, orderBy: { id: "asc" }, take: 101 },
      _count: { select: { requestedReviewers: true } }
    }
  });
  const truncated =
    rows.length > projectsLimit || issues.length > resourceLimit || pulls.length > resourceLimit;
  const source = {
    repositories,
    issues: issues.slice(0, resourceLimit),
    pulls: pulls.slice(0, resourceLimit).filter((p) => p.issue.repositoryId === p.repositoryId)
  };
  const items = buildInboxItems(source, now);
  const workflow = await tx.inboxItemState.findMany({
    where: { organizationId, userId, issueId: { in: items.map((i) => i.id) } }
  });
  const states = new Map(workflow.map((w) => [w.issueId, w]));
  const projects = new Map(repositories.map((r) => [r.id, r]));
  const byPull = new Map(source.pulls.map((p) => [p.issue.id, p]));
  const byIssue = new Map(source.issues.map((i) => [i.id, i]));
  const findings: CareFinding[] = [];
  let hidden = 0;
  for (const item of items) {
    const pull = byPull.get(item.id);
    const openedAt = (pull ?? byIssue.get(item.id)!).remoteCreatedAt.toISOString();
    const requested = pull?._count.requestedReviewers ?? 0;
    // Inbox age alone doesn't establish an outstanding review request.
    if (pull && !pull.draft && (!requested || requested > 100)) continue;
    if (applyWorkflow(item, states.get(item.id), now).workflow.state !== "active") {
      hidden++;
      continue;
    }
    const finding = (
      {
        security_label: "security",
        waiting_review: "requested-review",
        unassigned: "unassigned",
        stale_activity: "inactive",
        stale_draft: "draft"
      } as const
    )[item.reason.code];
    const reasons = item.reasons.map((r) => r.code);
    const observation = {
      security: "Security label present",
      unassigned: "No assignee recorded",
      "requested-review": requested + " reviewer request" + (requested === 1 ? "" : "s") + " recorded",
      inactive:
        Math.max(0, Math.floor((now.getTime() - Date.parse(item.remoteUpdatedAt)) / day)) +
        " days since the last recorded update",
      draft: "Still marked as a draft"
    }[finding];
    const revision = createHash("sha256")
      .update(
        JSON.stringify([
          "care/v1",
          organizationId,
          item.repository.id,
          item.id,
          item.kind,
          item.number,
          item.remoteUpdatedAt,
          pull?.issue.remoteUpdatedAt,
          item.title,
          openedAt,
          item.severity,
          reasons,
          requested,
          pull?.requestedReviewers.map((r) => r.id),
          item.labels.slice().sort(),
          item.assignees.slice().sort()
        ])
      )
      .digest("hex");
    findings.push({
      version: "care/v1",
      organizationId,
      repository: { id: item.repository.id, fullName: item.repository.fullName },
      id: item.id,
      kind: item.kind,
      number: item.number,
      title: item.title,
      revision,
      updatedAt: item.remoteUpdatedAt,
      openedAt,
      severity: item.severity,
      reasons,
      finding,
      observation,
      next: steps[finding],
      ageDays: item.ageDays,
      syncAt: projects.get(item.repository.id)!.lastSuccessfulSyncAt?.toISOString() ?? null,
      reviewSyncAt: pull && !pull.reviewDirty ? (pull.reviewSyncedAt?.toISOString() ?? null) : null,
      requested
    });
  }
  const plan = planCare(findings);
  return {
    ...plan,
    summary: {
      ...plan.summary,
      projects: repositories.length,
      truncated,
      hidden,
      partial:
        truncated ||
        repositories.some((r) => !r.lastSuccessfulSyncAt) ||
        pulls.some((p) => p.reviewDirty || !p.reviewSyncedAt || p._count.requestedReviewers > 100)
    }
  };
}
