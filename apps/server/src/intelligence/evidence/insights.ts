import { prisma } from "../../repository-access.js";
import type { Request } from "express";

import { ApiError } from "../../errors.js";
import { requireMembership } from "../../auth/workspace.js";
import { getAuthContext } from "../../middleware/auth.middleware.js";
import { parseInput } from "../../http/validate.js";
import { findingDecisions, type DecisionRow } from "./decisions.js";
import { assessQuality } from "./quality.js";
import { intelligenceInsightsQuerySchema } from "./schemas.js";
import { daysSince } from "./text.js";
import type {
  WorkspaceInsightDto,
  WorkspaceInsightsDto,
  WorkspaceInsightExampleDto
} from "./types.js";

export const INSIGHT_ISSUE_LIMIT = 250;
export const INSIGHT_PULL_LIMIT = 200;
export const INSIGHT_RESPONSE_BATCH = 1_000;

const REVIEW_WAIT_DAYS = 7;

type LoadedItem = {
  id: string;
  number: number;
  title: string;
  body: string | null;
  htmlUrl: string;
  repositoryId: string;
  repository: { id: string; name: string; fullName: string };
  authorId: string | null;
  createdAt: Date;
  updatedAt: Date;
  labels: string[];
  kind: "issue" | "pull";
  draft: boolean;
  requestedReviewers: { id: string; login: string }[];
  reviews: { state: string; submittedAt: Date | null; authorId: string | null; authorLogin: string | null }[];
};

const example = (item: LoadedItem): WorkspaceInsightExampleDto => ({
  id: item.id,
  kind: item.kind,
  number: item.number,
  title: item.title,
  repository: item.repository.fullName,
  htmlUrl: item.htmlUrl
});

const loadOpenIssues = async (
  organizationId: string,
  repositoryId?: string
): Promise<LoadedItem[]> => {
  const rows = await prisma.issue.findMany({
    where: {
      organizationId,
      deletedAt: null,
      state: "OPEN",
      pullRequest: { is: null },
      ...(repositoryId ? { repositoryId } : {})
    },
    orderBy: { remoteUpdatedAt: "asc" },
    take: INSIGHT_ISSUE_LIMIT,
    select: {
      id: true,
      number: true,
      title: true,
      body: true,
      htmlUrl: true,
      repositoryId: true,
      repository: { select: { id: true, name: true, fullName: true } },
      authorId: true,
      remoteCreatedAt: true,
      remoteUpdatedAt: true,
      labels: {
        where: { label: { deletedAt: null } },
        select: { label: { select: { name: true } } }
      }
    }
  });

  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    title: row.title,
    body: row.body,
    htmlUrl: row.htmlUrl,
    repositoryId: row.repositoryId,
    repository: row.repository,
    authorId: row.authorId,
    createdAt: row.remoteCreatedAt,
    updatedAt: row.remoteUpdatedAt,
    labels: row.labels.map((entry) => entry.label.name),
    kind: "issue",
    draft: false,
    requestedReviewers: [],
    reviews: []
  }));
};

const loadOpenPulls = async (
  organizationId: string,
  repositoryId?: string
): Promise<LoadedItem[]> => {
  const rows = await prisma.pullRequest.findMany({
    where: {
      organizationId,
      deletedAt: null,
      state: "OPEN",
      ...(repositoryId ? { repositoryId } : {})
    },
    orderBy: { remoteUpdatedAt: "asc" },
    take: INSIGHT_PULL_LIMIT,
    select: {
      id: true,
      issueId: true,
      draft: true,
      remoteCreatedAt: true,
      remoteUpdatedAt: true,
      repositoryId: true,
      repository: { select: { id: true, name: true, fullName: true } },
      requestedReviewers: {
        select: { actor: { select: { id: true, login: true } } },
        orderBy: { createdAt: "asc" }
      },
      reviews: {
        select: {
          state: true,
          submittedAt: true,
          authorId: true,
          author: { select: { login: true } }
        }
      },
      issue: {
        select: {
          id: true,
          number: true,
          title: true,
          body: true,
          htmlUrl: true,
          authorId: true,
          labels: {
            where: { label: { deletedAt: null } },
            select: { label: { select: { name: true } } }
          }
        }
      }
    }
  });

  return rows.map((row) => ({
    id: row.issue.id,
    number: row.issue.number,
    title: row.issue.title,
    body: row.issue.body,
    htmlUrl: row.issue.htmlUrl,
    repositoryId: row.repositoryId,
    repository: row.repository,
    authorId: row.issue.authorId,
    createdAt: row.remoteCreatedAt,
    updatedAt: row.remoteUpdatedAt,
    labels: row.issue.labels.map((entry) => entry.label.name),
    kind: "pull",
    draft: row.draft,
    requestedReviewers: row.requestedReviewers.map((entry) => entry.actor),
    reviews: row.reviews.map((review) => ({
      state: review.state,
      submittedAt: review.submittedAt,
      authorId: review.authorId,
      authorLogin: review.author?.login ?? null
    }))
  }));
};

const firstContributionKeys = async (
  organizationId: string,
  items: LoadedItem[]
): Promise<Set<string>> => {
  const authorIds = [...new Set(items.map((item) => item.authorId).filter(Boolean))] as string[];
  const repositoryIds = [...new Set(items.map((item) => item.repositoryId))];
  if (authorIds.length === 0) return new Set();

  const rows = await prisma.issue.groupBy({
    by: ["repositoryId", "authorId"],
    where: {
      organizationId,
      deletedAt: null,
      repositoryId: { in: repositoryIds },
      authorId: { in: authorIds }
    },
    _min: { remoteCreatedAt: true }
  });

  const earliest = new Map(
    rows.map((row) => [
      `${row.repositoryId}:${row.authorId}`,
      row._min.remoteCreatedAt?.getTime() ?? null
    ])
  );

  return new Set(
    items
      .filter((item) => {
        if (!item.authorId) return false;
        const earliestAt = earliest.get(`${item.repositoryId}:${item.authorId}`);
        return earliestAt !== null && earliestAt === item.createdAt.getTime();
      })
      .map((item) => item.id)
  );
};

const respondedIds = async (
  organizationId: string,
  items: LoadedItem[]
): Promise<Set<string>> => {
  if (items.length === 0) return new Set();
  const ids = items.map((item) => item.id);
  const [comments, reviews] = await Promise.all([
    prisma.issueComment.findMany({
      where: {
        organizationId,
        issueId: { in: ids },
        deletedAt: null
      },
      orderBy: { remoteCreatedAt: "asc" },
      take: INSIGHT_RESPONSE_BATCH,
      select: { issueId: true, authorId: true }
    }),
    prisma.pullRequestReview.findMany({
      where: {
        organizationId,
        pullRequest: { issueId: { in: ids } },
        submittedAt: { not: null }
      },
      orderBy: { submittedAt: "asc" },
      take: INSIGHT_RESPONSE_BATCH,
      select: {
        authorId: true,
        pullRequest: { select: { issueId: true } }
      }
    })
  ]);

  const authors = new Map(items.map((item) => [item.id, item.authorId]));
  const responded = new Set<string>();
  for (const comment of comments) {
    if (comment.authorId && comment.authorId !== authors.get(comment.issueId)) {
      responded.add(comment.issueId);
    }
  }
  for (const review of reviews) {
    const issueId = review.pullRequest.issueId;
    if (review.authorId && review.authorId !== authors.get(issueId)) {
      responded.add(issueId);
    }
  }
  return responded;
};

const loadFindingDecisions = async (
  organizationId: string,
  issueIds: string[]
): Promise<Map<string, DecisionRow[]>> => {
  if (issueIds.length === 0) return new Map();
  const rows = await prisma.intelligenceDecision.findMany({
    where: {
      organizationId,
      issueId: { in: issueIds },
      kind: "FINDING"
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      issueId: true,
      relatedIssueId: true,
      kind: true,
      key: true,
      value: true,
      note: true,
      evidenceSignature: true,
      createdAt: true,
      actorUserId: true,
      actor: { select: { name: true } }
    }
  });

  const byIssue = new Map<string, DecisionRow[]>();
  for (const row of rows) {
    const mapped: DecisionRow = {
      id: row.id,
      issueId: row.issueId,
      relatedIssueId: row.relatedIssueId,
      kind: row.kind,
      key: row.key,
      value: row.value,
      note: row.note,
      evidenceSignature: row.evidenceSignature,
      createdAt: row.createdAt,
      actorUserId: row.actorUserId,
      actorName: row.actor.name
    };
    const list = byIssue.get(row.issueId) ?? [];
    list.push(mapped);
    byIssue.set(row.issueId, list);
  }
  return byIssue;
};

export const getWorkspaceInsights = async (
  request: Request,
  organizationId: string,
  rawQuery: unknown
): Promise<WorkspaceInsightsDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  const query = parseInput(intelligenceInsightsQuerySchema, rawQuery);

  if (query.repositoryId) {
    const repository = await prisma.repository.findFirst({
      where: { id: query.repositoryId, organizationId },
      select: { id: true }
    });
    if (!repository) {
      throw new ApiError(400, "VALIDATION_ERROR", "Unknown repository for this workspace.");
    }
  }

  const now = new Date();
  const [issues, pulls] = await Promise.all([
    loadOpenIssues(organizationId, query.repositoryId),
    loadOpenPulls(organizationId, query.repositoryId)
  ]);
  const items = [...issues, ...pulls];
  const itemById = new Map(items.map((item) => [item.id, item]));

  const firstContribution = await firstContributionKeys(organizationId, items);
  const firstTimeItems = items.filter((item) => firstContribution.has(item.id));
  const responded = await respondedIds(organizationId, firstTimeItems);
  const firstTimeWaiting = firstTimeItems.filter((item) => !responded.has(item.id));

  const decisions = await loadFindingDecisions(
    organizationId,
    items.map((item) => item.id)
  );

  const insights: WorkspaceInsightDto[] = [];

  if (firstTimeWaiting.length > 0) {
    const examples = [...firstTimeWaiting]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, 3)
      .map(example);
    const oldest = examples[0];
    insights.push({
      type: "first_response",
      title:
        firstTimeWaiting.length === 1
          ? "A first-time contributor is waiting for a first response"
          : `${firstTimeWaiting.length} first-time contributors are waiting for a first response`,
      summary:
        "These conversations are the author's first stored issue or pull request in their repository, and no response from another participant is stored.",
      recommendation:
        "Respond to first-time contributors first. A short acknowledgement or a clear next step keeps the contribution from going cold.",
      evidence: [
        {
          label: "Waiting conversations",
          detail: `${firstTimeWaiting.length} of ${firstTimeItems.length} first-time contributions have no stored response from another participant.`,
          source: "derived"
        },
        ...(oldest
          ? [
              {
                label: "Oldest example",
                detail: `#${oldest.number} in ${oldest.repository} has been open ${daysSince(
                  itemById.get(oldest.id)?.createdAt ?? now,
                  now
                )} days.`,
                source: "derived" as const
              }
            ]
          : [])
      ],
      confidence: "moderate",
      certainty: "deterministic",
      count: firstTimeWaiting.length,
      examples
    });
  }

  const reviewLoad = new Map<string, LoadedItem[]>();
  let requestedTotal = 0;
  for (const pull of pulls) {
    if (pull.draft) continue;
    const reviewedBy = new Set(
      pull.reviews
        .filter((review) => review.submittedAt !== null)
        .map((review) => review.authorLogin)
        .filter(Boolean)
    );
    for (const reviewer of pull.requestedReviewers) {
      if (reviewedBy.has(reviewer.login)) continue;
      requestedTotal += 1;
      const list = reviewLoad.get(reviewer.login) ?? [];
      list.push(pull);
      reviewLoad.set(reviewer.login, list);
    }
  }

  const topReviewer = [...reviewLoad.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  if (topReviewer && topReviewer[1].length >= 3 && topReviewer[1].length / requestedTotal >= 0.4) {
    const [login, assigned] = topReviewer;
    insights.push({
      type: "review_bottleneck",
      title: `Review requests are concentrated on @${login}`,
      summary: `${assigned.length} of ${requestedTotal} outstanding review requests name @${login}. This describes workload concentration, not a judgment about the reviewer.`,
      recommendation:
        "Distribute the next review requests or add another reviewer for this area. A second reviewer also reduces single-person knowledge concentration.",
      evidence: [
        {
          label: "Requested reviews",
          detail: `${assigned.length} open review requests name @${login}.`,
          source: "repository"
        },
        {
          label: "Share of outstanding requests",
          detail: `${Math.round((assigned.length / requestedTotal) * 100)}% of outstanding review requests are assigned to @${login}.`,
          source: "derived"
        }
      ],
      confidence: "moderate",
      certainty: "inference",
      count: assigned.length,
      examples: assigned
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .slice(0, 3)
        .map(example)
    });
  }

  const waitingReview = pulls
    .filter((pull) => !pull.draft)
    .filter((pull) => {
      const humanReviews = pull.reviews.filter(
        (review) => review.submittedAt !== null && review.authorId !== pull.authorId
      );
      return humanReviews.length === 0 && daysSince(pull.createdAt, now) >= REVIEW_WAIT_DAYS;
    });

  if (waitingReview.length > 0) {
    const examples = [...waitingReview]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, 3)
      .map(example);
    const oldest = examples[0];
    insights.push({
      type: "waiting_review",
      title:
        waitingReview.length === 1
          ? "A pull request is waiting for its first review"
          : `${waitingReview.length} pull requests are waiting for a first review`,
      summary:
        "These ready pull requests have no submitted review from another participant and have been open beyond the review wait threshold.",
      recommendation:
        "Prioritise the oldest pull request or request a specific reviewer so the author has a clear next step.",
      evidence: [
        {
          label: "Unreviewed pull requests",
          detail: `${waitingReview.length} open, non-draft pull requests have no submitted human review.`,
          source: "derived"
        },
        ...(oldest
          ? [
              {
                label: "Oldest example",
                detail: `#${oldest.number} in ${oldest.repository} has been open ${daysSince(
                  itemById.get(oldest.id)?.createdAt ?? now,
                  now
                )} days.`,
                source: "derived" as const
              }
            ]
          : [])
      ],
      confidence: "high",
      certainty: "deterministic",
      count: waitingReview.length,
      examples
    });
  }

  const missingContext: { item: LoadedItem; code: string }[] = [];
  for (const item of items) {
    const quality = assessQuality(
      {
        kind: item.kind,
        title: item.title,
        body: item.body,
        labels: item.labels,
        draft: item.draft
      },
      findingDecisions(decisions.get(item.id) ?? [])
    );
    const open = quality.findings.find((finding) => finding.status === "open");
    if (open) missingContext.push({ item, code: open.code });
  }

  if (missingContext.length >= 3) {
    const counts = new Map<string, number>();
    for (const entry of missingContext) {
      counts.set(entry.code, (counts.get(entry.code) ?? 0) + 1);
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;
    const codeLabels: Record<string, string> = {
      missing_reproduction_steps: "reproduction steps",
      missing_expected_behavior: "expected behaviour",
      missing_actual_behavior: "observed behaviour",
      missing_environment: "environment or version",
      missing_error_details: "error details",
      missing_testing_information: "testing information",
      missing_change_summary: "a change summary",
      missing_motivation: "motivation",
      missing_description: "a description",
      empty_description: "a description",
      undocumented_breaking_change: "breaking-change notes"
    };
    insights.push({
      type: "missing_context",
      title: "Several open conversations are missing review context",
      summary: `${missingContext.length} of ${items.length} open conversations have at least one missing-context finding. The most common is ${codeLabels[top[0]] ?? top[0]}.`,
      recommendation:
        "Update the issue or pull request template to ask for the recurring detail. This reduces back-and-forth without judging individual contributors.",
      evidence: [
        {
          label: "Finding count",
          detail: `${missingContext.length} open conversations have a missing-context finding after dismissed findings are removed.`,
          source: "derived"
        },
        {
          label: "Most common gap",
          detail: `${top[1]} conversations are missing ${codeLabels[top[0]] ?? top[0]}.`,
          source: "derived"
        }
      ],
      confidence: "moderate",
      certainty: "deterministic",
      count: missingContext.length,
      examples: missingContext.slice(0, 3).map((entry) => example(entry.item))
    });
  }

  const order: Record<WorkspaceInsightDto["type"], number> = {
    first_response: 0,
    review_bottleneck: 1,
    waiting_review: 2,
    unanswered_feedback: 3,
    missing_context: 4
  };
  insights.sort((a, b) => order[a.type] - order[b.type]);

  return {
    version: "maintenance-insights/v1",
    generatedAt: now.toISOString(),
    organizationId,
    repositoryId: query.repositoryId ?? null,
    insights,
    scanned: {
      openIssues: issues.length,
      openPullRequests: pulls.length,
      truncated:
        issues.length >= INSIGHT_ISSUE_LIMIT || pulls.length >= INSIGHT_PULL_LIMIT
    },
    limitations: [
      "Insights use stored issues, pull requests, comments, reviews, labels, and timestamps. Maintainer membership is not inferred.",
      "First-contribution status is based on stored issues and pull requests in the same repository, not GitHub account age.",
      "Review concentration describes workload, not an individual's performance or wellbeing.",
      "Scans are bounded. Counts above the bound are reported as partial rather than estimated."
    ]
  };
};
