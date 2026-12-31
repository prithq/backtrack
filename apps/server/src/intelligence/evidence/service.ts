import { prisma } from "../../repository-access.js";
import type { Request } from "express";

import { ApiError } from "../../errors.js";
import { requireMembership } from "../../auth/workspace.js";
import { parseInput } from "../../http/validate.js";
import { getAuthContext } from "../../middleware/auth.middleware.js";
import {
  findingDecisions,
  relationshipDecisions,
  stalenessDecisions,
  type DecisionRow
} from "./decisions.js";
import {
  buildContributorContext,
  buildReviewContext,
  type ContributorHistory
} from "./contributors.js";
import { assessQuality } from "./quality.js";
import { rankRelationships, type RelationshipResource } from "./relationships.js";
import {
  classifyStaleness,
  STALENESS_ABANDONED_AFTER_DAYS,
  STALENESS_GRACE_DAYS
} from "./staleness.js";
import type {
  EvidenceEvent,
  EvidenceResource,
  ItemIntelligenceDto
} from "./types.js";
import {
  evidenceDecisionBodySchema,
  type EvidenceDecisionInput
} from "./schemas.js";

export const EVIDENCE_ANALYSIS_VERSION = "maintenance-intelligence/v1";
export const RELATIONSHIP_CANDIDATE_LIMIT = 200;
export const EVENT_HISTORY_LIMIT = 100;

const toDecisionRow = (row: {
  id: string;
  issueId: string;
  relatedIssueId: string | null;
  kind: "FINDING" | "RELATIONSHIP" | "STALENESS";
  key: string;
  value: string;
  note: string | null;
  evidenceSignature: string;
  createdAt: Date;
  actorUserId: string;
  actor: { name: string | null };
}): DecisionRow => ({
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
});

const loadIssue = async (organizationId: string, issueId: string) => {
  const issue = await prisma.issue.findFirst({
    where: { id: issueId, organizationId, deletedAt: null },
    select: {
      id: true,
      number: true,
      title: true,
      body: true,
      state: true,
      htmlUrl: true,
      commentsCount: true,
      remoteCreatedAt: true,
      remoteUpdatedAt: true,
      repositoryId: true,
      author: { select: { id: true, login: true, accountType: true } },
      repository: { select: { id: true, name: true, fullName: true } },
      labels: {
        where: { label: { deletedAt: null } },
        select: { label: { select: { name: true } } }
      },
      assignees: { select: { actor: { select: { id: true, login: true } } } },
      pullRequest: {
        select: {
          id: true,
          state: true,
          draft: true,
          remoteCreatedAt: true,
          remoteUpdatedAt: true,
          requestedReviewers: {
            select: { actor: { select: { id: true, login: true } } },
            orderBy: { createdAt: "asc" }
          },
          reviews: {
            orderBy: { submittedAt: "asc" },
            select: {
              state: true,
              submittedAt: true,
              authorId: true,
              body: true,
              author: { select: { login: true } }
            }
          }
        }
      },
      comments: {
        where: { deletedAt: null },
        orderBy: { remoteCreatedAt: "asc" },
        take: EVENT_HISTORY_LIMIT,
        select: {
          id: true,
          body: true,
          remoteCreatedAt: true,
          authorId: true,
          author: { select: { login: true } }
        }
      }
    }
  });

  if (!issue) throw new ApiError(404, "NOT_FOUND", "Conversation not found");
  return issue;
};

const toEvidenceResource = (
  issue: Awaited<ReturnType<typeof loadIssue>>
): EvidenceResource => {
  const pull = issue.pullRequest;
  const kind = pull ? "pull" : "issue";
  const state = pull ? pull.state : issue.state;
  const createdAt = pull ? pull.remoteCreatedAt : issue.remoteCreatedAt;
  const updatedAt = pull ? pull.remoteUpdatedAt : issue.remoteUpdatedAt;
  const author = issue.author
    ? { id: issue.author.id, login: issue.author.login, accountType: issue.author.accountType }
    : null;

  const events: EvidenceEvent[] = [];
  if (author) {
    events.push({
      at: createdAt,
      actorId: author.id,
      actorLogin: author.login,
      kind: "created",
      summary: kind === "pull" ? "Pull request opened" : "Issue opened",
      body: issue.body
    });
  }
  for (const comment of issue.comments) {
    events.push({
      at: comment.remoteCreatedAt,
      actorId: comment.authorId,
      actorLogin: comment.author?.login ?? null,
      kind: "comment",
      summary: "Comment",
      body: comment.body
    });
  }
  for (const review of pull?.reviews ?? []) {
    if (!review.submittedAt) continue;
    events.push({
      at: review.submittedAt,
      actorId: review.authorId,
      actorLogin: review.author?.login ?? null,
      kind: "review",
      summary: "Review",
      reviewState: review.state,
      body: review.body
    });
  }
  events.sort((a, b) => a.at.getTime() - b.at.getTime());

  return {
    id: issue.id,
    kind,
    number: issue.number,
    title: issue.title,
    body: issue.body,
    state,
    draft: pull?.draft ?? false,
    htmlUrl: issue.htmlUrl,
    repository: issue.repository,
    author,
    labels: issue.labels.map((entry) => entry.label.name),
    assignees: issue.assignees.map((entry) => entry.actor.login),
    createdAt,
    updatedAt,
    commentsCount: issue.commentsCount,
    requestedReviewers: pull?.requestedReviewers.map((entry) => entry.actor.login) ?? [],
    events,
    reviews:
      pull?.reviews.map((review) => ({
        state: review.state,
        submittedAt: review.submittedAt,
        authorId: review.authorId,
        authorLogin: review.author?.login ?? null,
        body: review.body
      })) ?? []
  };
};

const loadDecisions = async (
  organizationId: string,
  issueId: string
): Promise<DecisionRow[]> => {
  const rows = await prisma.intelligenceDecision.findMany({
    where: { organizationId, issueId },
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
  return rows.map(toDecisionRow);
};

const loadRelationshipCandidates = async (
  organizationId: string,
  repositoryId: string,
  excludeIssueId: string
): Promise<RelationshipResource[]> => {
  const rows = await prisma.issue.findMany({
    where: {
      organizationId,
      repositoryId,
      deletedAt: null,
      id: { not: excludeIssueId }
    },
    orderBy: { remoteUpdatedAt: "desc" },
    take: RELATIONSHIP_CANDIDATE_LIMIT,
    select: {
      id: true,
      number: true,
      title: true,
      body: true,
      state: true,
      htmlUrl: true,
      remoteUpdatedAt: true,
      repository: { select: { id: true, name: true, fullName: true } },
      labels: {
        where: { label: { deletedAt: null } },
        select: { label: { select: { name: true } } }
      },
      pullRequest: { select: { id: true, state: true } }
    }
  });

  return rows.map((row) => ({
    id: row.id,
    kind: row.pullRequest ? "pull" : "issue",
    number: row.number,
    title: row.title,
    body: row.body,
    state: row.pullRequest?.state ?? row.state,
    htmlUrl: row.htmlUrl,
    repository: row.repository,
    labels: row.labels.map((entry) => entry.label.name),
    updatedAt: row.remoteUpdatedAt
  }));
};

const loadContributorHistory = async (
  organizationId: string,
  repositoryId: string,
  issueId: string,
  authorId: string | null,
  state: string
): Promise<ContributorHistory> => {
  if (!authorId) {
    return {
      author: null,
      currentIssueId: issueId,
      earliestIssueId: null,
      contributionCount: null,
      state
    };
  }

  const [earliest, count] = await Promise.all([
    prisma.issue.findFirst({
      where: { organizationId, repositoryId, authorId, deletedAt: null },
      orderBy: { remoteCreatedAt: "asc" },
      select: { id: true }
    }),
    prisma.issue.count({
      where: { organizationId, repositoryId, authorId, deletedAt: null }
    })
  ]);

  return {
    author: null,
    currentIssueId: issueId,
    earliestIssueId: earliest?.id ?? null,
    contributionCount: count,
    state
  };
};

export const getItemIntelligence = async (
  request: Request,
  organizationId: string,
  issueId: string
): Promise<ItemIntelligenceDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const now = new Date();
  const issue = await loadIssue(organizationId, issueId);
  const resource = toEvidenceResource(issue);
  const decisions = await loadDecisions(organizationId, issueId);
  const candidates = await loadRelationshipCandidates(
    organizationId,
    issue.repositoryId,
    issue.id
  );

  const history = await loadContributorHistory(
    organizationId,
    issue.repositoryId,
    issue.id,
    issue.author?.id ?? null,
    resource.state
  );
  history.author = resource.author;

  const quality = assessQuality(
    {
      kind: resource.kind,
      title: resource.title,
      body: resource.body,
      labels: resource.labels,
      draft: resource.draft
    },
    findingDecisions(decisions)
  );

  const relationships = rankRelationships(
    {
      id: resource.id,
      kind: resource.kind,
      number: resource.number,
      title: resource.title,
      body: resource.body,
      state: resource.state,
      htmlUrl: resource.htmlUrl,
      repository: resource.repository,
      labels: resource.labels,
      updatedAt: resource.updatedAt
    },
    candidates,
    relationshipDecisions(decisions)
  );

  const staleness = classifyStaleness(
    resource,
    {
      now,
      graceDays: STALENESS_GRACE_DAYS,
      abandonedAfterDays: STALENESS_ABANDONED_AFTER_DAYS
    },
    stalenessDecisions(decisions)
  );

  const contributor = buildContributorContext(
    history,
    resource.events,
    resource.createdAt
  );

  const review = buildReviewContext(
    resource.requestedReviewers,
    resource.reviews,
    resource.author?.id ?? null,
    resource.createdAt
  );

  return {
    version: EVIDENCE_ANALYSIS_VERSION,
    generatedAt: now.toISOString(),
    organizationId,
    item: {
      id: resource.id,
      kind: resource.kind,
      number: resource.number,
      title: resource.title,
      htmlUrl: resource.htmlUrl,
      state: resource.state.toLowerCase(),
      repository: resource.repository
    },
    quality,
    relationships,
    staleness,
    contributor,
    review,
    limitations: [
      "Analysis uses stored titles, descriptions, comments, reviews, labels, assignments, and timestamps. It does not inspect code diffs, CI checks, mergeability, repository templates, or external links.",
      "Findings are deterministic heuristics with explicit certainty. Moderate and low-confidence findings may be wrong; every finding is dismissible.",
      "Potential relationships are bounded to the most recently updated 200 conversations in the same repository. They are suggestions, not duplication facts.",
      "No GitHub resource is changed by this analysis. A maintainer decision is recorded as an append-only observation."
    ]
  };
};

export const recordIntelligenceDecision = async (
  request: Request,
  organizationId: string,
  issueId: string,
  idempotencyKey: string,
  rawInput: unknown
): Promise<{ decision: DecisionRow; replayed: boolean }> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);
  const input: EvidenceDecisionInput = parseInput(evidenceDecisionBodySchema, rawInput);

  const issue = await prisma.issue.findFirst({
    where: { id: issueId, organizationId, deletedAt: null },
    select: { id: true, repositoryId: true }
  });
  if (!issue) throw new ApiError(404, "NOT_FOUND", "Conversation not found");

  let relatedIssueId: string | null = null;
  let key = input.key;

  if (input.kind === "RELATIONSHIP") {
    if (!input.relatedIssueId) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "A relationship decision requires relatedIssueId."
      );
    }
    if (input.relatedIssueId === issueId) {
      throw new ApiError(400, "VALIDATION_ERROR", "A conversation cannot relate to itself.");
    }
    const related = await prisma.issue.findFirst({
      where: {
        id: input.relatedIssueId,
        organizationId,
        repositoryId: issue.repositoryId,
        deletedAt: null
      },
      select: { id: true }
    });
    if (!related) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "The related conversation is not in this repository."
      );
    }
    relatedIssueId = related.id;
    key = `relationship:${related.id}`;
  } else if (input.kind === "STALENESS") {
    key = "staleness";
  }

  const existing = await prisma.intelligenceDecision.findUnique({
    where: {
      organizationId_idempotencyKey: { organizationId, idempotencyKey }
    },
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

  if (existing) {
    const same =
      existing.issueId === issueId &&
      existing.kind === input.kind &&
      existing.key === key &&
      existing.value === input.value &&
      (existing.relatedIssueId ?? null) === relatedIssueId;
    if (!same) {
      throw new ApiError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This Idempotency-Key was already used for a different decision."
      );
    }
    return { decision: toDecisionRow(existing), replayed: true };
  }

  const created = await prisma.intelligenceDecision.create({
    data: {
      organizationId,
      repositoryId: issue.repositoryId,
      issueId,
      relatedIssueId,
      kind: input.kind,
      key,
      value: input.value,
      note: input.note ?? null,
      evidenceSignature: input.evidenceSignature ?? "",
      actorUserId: context.user.id,
      idempotencyKey
    },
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

  return { decision: toDecisionRow(created), replayed: false };
};
