import { prisma } from "../repository-access.js";

import { findingDecisions, relationshipDecisions, stalenessDecisions, type DecisionRow } from "../intelligence/evidence/decisions.js";
import { assessQuality } from "../intelligence/evidence/quality.js";
import { rankRelationships, type RelationshipResource } from "../intelligence/evidence/relationships.js";
import {
  classifyStaleness,
  STALENESS_ABANDONED_AFTER_DAYS,
  STALENESS_GRACE_DAYS
} from "../intelligence/evidence/staleness.js";
import type { EvidenceEvent, EvidenceResource } from "../intelligence/evidence/types.js";
import { buildInboxItems } from "../inbox/source.js";
import { loadInboxSource } from "../inbox/service.js";
import type { PolicyIntelligenceInput, PolicyResourceInput } from "./types.js";

const COMMENT_SAMPLE = 500;
const REVIEW_SAMPLE = 500;
const RELATIONSHIP_CANDIDATES = 200;

type BaseRow = {
  id: string;
  number: number;
  title: string;
  body: string | null;
  state: string;
  htmlUrl: string;
  remoteCreatedAt: Date;
  remoteUpdatedAt: Date;
  repositoryId: string;
  author: { id: string; login: string; accountType: string } | null;
  repository: { id: string; name: string; fullName: string };
  labels: { label: { name: string } }[];
  assignees: { actor: { login: string } }[];
  pullRequest: {
    draft: boolean;
    state: string;
    remoteCreatedAt: Date;
    remoteUpdatedAt: Date;
    requestedReviewers: { actor: { login: string } }[];
  } | null;
};

type CommentRow = {
  issueId: string;
  body: string;
  authorId: string | null;
  remoteCreatedAt: Date;
  author: { login: string } | null;
};

type ReviewRow = {
  pullRequest: { issueId: string };
  state: string;
  body: string | null;
  submittedAt: Date | null;
  authorId: string | null;
  author: { login: string } | null;
};

export interface PolicyCandidate {
  resource: PolicyResourceInput;
  intelligence: PolicyIntelligenceInput;
}

const loadBases = async (organizationId: string, issueIds: string[]) => {
  if (issueIds.length === 0) return [];
  return prisma.issue.findMany({
    where: { organizationId, id: { in: issueIds }, deletedAt: null },
    select: {
      id: true,
      number: true,
      title: true,
      body: true,
      state: true,
      htmlUrl: true,
      remoteCreatedAt: true,
      remoteUpdatedAt: true,
      repositoryId: true,
      author: { select: { id: true, login: true, accountType: true } },
      repository: { select: { id: true, name: true, fullName: true } },
      labels: {
        where: { label: { deletedAt: null } },
        select: { label: { select: { name: true } } }
      },
      assignees: { select: { actor: { select: { login: true } } } },
      pullRequest: {
        select: {
          draft: true,
          state: true,
          remoteCreatedAt: true,
          remoteUpdatedAt: true,
          requestedReviewers: { select: { actor: { select: { login: true } } } }
        }
      }
    }
  });
};

const loadComments = async (organizationId: string, issueIds: string[]) => {
  if (issueIds.length === 0) return new Map<string, CommentRow>();
  const [earliest, latest] = await Promise.all([
    prisma.issueComment.findMany({
      where: { organizationId, issueId: { in: issueIds }, deletedAt: null },
      orderBy: { remoteCreatedAt: "asc" },
      take: COMMENT_SAMPLE,
      select: {
        id: true,
        issueId: true,
        body: true,
        authorId: true,
        remoteCreatedAt: true,
        author: { select: { login: true } }
      }
    }),
    prisma.issueComment.findMany({
      where: { organizationId, issueId: { in: issueIds }, deletedAt: null },
      orderBy: { remoteCreatedAt: "desc" },
      take: COMMENT_SAMPLE,
      select: {
        id: true,
        issueId: true,
        body: true,
        authorId: true,
        remoteCreatedAt: true,
        author: { select: { login: true } }
      }
    })
  ]);
  return new Map(
    [...earliest, ...latest].map((comment) => [comment.id, comment])
  );
};

const loadReviews = async (organizationId: string, issueIds: string[]) => {
  if (issueIds.length === 0) return [];
  return prisma.pullRequestReview.findMany({
    where: {
      organizationId,
      pullRequest: { issueId: { in: issueIds } },
      submittedAt: { not: null }
    },
    orderBy: { submittedAt: "asc" },
    take: REVIEW_SAMPLE,
    select: {
      state: true,
      body: true,
      submittedAt: true,
      authorId: true,
      author: { select: { login: true } },
      pullRequest: { select: { issueId: true } }
    }
  });
};

const loadDecisions = async (organizationId: string, issueIds: string[]) => {
  if (issueIds.length === 0) return new Map<string, DecisionRow[]>();
  const rows = await prisma.intelligenceDecision.findMany({
    where: { organizationId, issueId: { in: issueIds } },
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

const loadRelationshipCandidates = async (
  organizationId: string,
  repositoryId: string
): Promise<RelationshipResource[]> => {
  const rows = await prisma.issue.findMany({
    where: { organizationId, repositoryId, deletedAt: null },
    orderBy: { remoteUpdatedAt: "desc" },
    take: RELATIONSHIP_CANDIDATES,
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

const toResource = (
  base: BaseRow,
  comments: CommentRow[],
  reviews: ReviewRow[]
): EvidenceResource => {
  const pull = base.pullRequest;
  const kind = pull ? "pull" : "issue";
  const state = pull ? pull.state : base.state;
  const createdAt = pull ? pull.remoteCreatedAt : base.remoteCreatedAt;
  const updatedAt = pull ? pull.remoteUpdatedAt : base.remoteUpdatedAt;
  const events: EvidenceEvent[] = [];
  if (base.author) {
    events.push({
      at: createdAt,
      actorId: base.author.id,
      actorLogin: base.author.login,
      kind: "created",
      summary: kind === "pull" ? "Pull request opened" : "Issue opened",
      body: base.body
    });
  }
  for (const comment of comments) {
    events.push({
      at: comment.remoteCreatedAt,
      actorId: comment.authorId,
      actorLogin: comment.author?.login ?? null,
      kind: "comment",
      summary: "Comment",
      body: comment.body
    });
  }
  for (const review of reviews) {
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
    id: base.id,
    kind,
    number: base.number,
    title: base.title,
    body: base.body,
    state,
    draft: pull?.draft ?? false,
    htmlUrl: base.htmlUrl,
    repository: base.repository,
    author: base.author
      ? { id: base.author.id, login: base.author.login, accountType: base.author.accountType }
      : null,
    labels: base.labels.map((entry) => entry.label.name),
    assignees: base.assignees.map((entry) => entry.actor.login),
    createdAt,
    updatedAt,
    commentsCount: comments.length,
    requestedReviewers: pull?.requestedReviewers.map((entry) => entry.actor.login) ?? [],
    events,
    reviews: reviews.map((review) => ({
      state: review.state,
      submittedAt: review.submittedAt,
      authorId: review.authorId,
      authorLogin: review.author?.login ?? null,
      body: review.body
    }))
  };
};

const unavailableCandidate = (resource: PolicyResourceInput): PolicyCandidate => ({
  resource,
  intelligence: {
    qualityAvailable: false,
    qualityFindings: [],
    qualityStatus: null,
    stalenessAvailable: false,
    stalenessState: null,
    stalenessConfidence: null,
    waitingSinceDays: null,
    relationshipsAvailable: false,
    relationships: []
  }
});

/**
 * Enriches a bounded issue set with Stage 10 evidence. Fixed queries: bases,
 * two comment samples, reviews, decisions, and one relationship-candidate set.
 * Used by both the policy page and the single-resource execution validator.
 */
const loadPolicyCandidatesForIssueIds = async (
  organizationId: string,
  repositoryId: string,
  issueIds: string[],
  fallbacks: Map<string, PolicyResourceInput>,
  now: Date
): Promise<PolicyCandidate[]> => {
  if (issueIds.length === 0) return [];

  const [bases, comments, reviews, decisions, relationshipCandidates] =
    await Promise.all([
      loadBases(organizationId, issueIds),
      loadComments(organizationId, issueIds),
      loadReviews(organizationId, issueIds),
      loadDecisions(organizationId, issueIds),
      loadRelationshipCandidates(organizationId, repositoryId)
    ]);

  const baseById = new Map((bases as BaseRow[]).map((row) => [row.id, row]));
  const commentsById = new Map<string, CommentRow[]>();
  for (const comment of comments.values()) {
    const list = commentsById.get(comment.issueId) ?? [];
    list.push(comment);
    commentsById.set(comment.issueId, list);
  }
  const reviewsById = new Map<string, ReviewRow[]>();
  for (const review of reviews) {
    const issueId = review.pullRequest.issueId;
    const list = reviewsById.get(issueId) ?? [];
    list.push(review);
    reviewsById.set(issueId, list);
  }

  return issueIds.flatMap((issueId) => {
    const base = baseById.get(issueId);
    if (!base) {
      const fallback = fallbacks.get(issueId);
      return fallback ? [unavailableCandidate(fallback)] : [];
    }

    const resource = toResource(
      base,
      commentsById.get(issueId) ?? [],
      reviewsById.get(issueId) ?? []
    );
    const rows = decisions.get(issueId) ?? [];
    const quality = assessQuality(
      {
        kind: resource.kind,
        title: resource.title,
        body: resource.body,
        labels: resource.labels,
        draft: resource.draft
      },
      findingDecisions(rows)
    );
    const staleness = classifyStaleness(
      resource,
      {
        now,
        graceDays: STALENESS_GRACE_DAYS,
        abandonedAfterDays: STALENESS_ABANDONED_AFTER_DAYS
      },
      stalenessDecisions(rows)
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
      relationshipCandidates,
      relationshipDecisions(rows)
    );

    return [{
      resource: {
        id: resource.id,
        kind: resource.kind,
        number: resource.number,
        title: resource.title,
        htmlUrl: resource.htmlUrl,
        state: resource.state,
        labels: resource.labels
      },
      intelligence: {
        qualityAvailable: true,
        qualityFindings: quality.findings.map((finding) => ({
          code: finding.code,
          confidence: finding.confidence,
          status: finding.status
        })),
        qualityStatus: quality.status,
        stalenessAvailable: true,
        stalenessState: staleness.state,
        stalenessConfidence: staleness.confidence,
        waitingSinceDays: staleness.waitingSinceDays,
        relationshipsAvailable: true,
        relationships: relationships.map((relationship) => ({
          key: relationship.key,
          type: relationship.type,
          confidence: relationship.confidence,
          status: relationship.status
        }))
      }
    }];
  });
};

/**
 * Loads policy candidates from the current inbox. The page is bounded and the
 * evidence queries are fixed; no per-item query is issued.
 */
export const loadPolicyCandidates = async (
  organizationId: string,
  repositoryId: string,
  limit: number,
  now: Date
): Promise<PolicyCandidate[]> => {
  const source = await loadInboxSource(organizationId, {
    repositoryId,
    state: "active",
    limit
  });
  const items = buildInboxItems(source, now).slice(0, limit);
  const fallbacks = new Map(
    items.map((item) => [
      item.id,
      {
        id: item.id,
        kind: item.kind,
        number: item.number,
        title: item.title,
        htmlUrl: item.htmlUrl,
        state: item.state,
        labels: item.labels
      } satisfies PolicyResourceInput
    ])
  );

  return loadPolicyCandidatesForIssueIds(
    organizationId,
    repositoryId,
    [...fallbacks.keys()],
    fallbacks,
    now
  );
};

/**
 * Fresh single-resource evidence for execution validation. The resource does
 * not have to be on the current inbox page; it must still belong to the
 * repository and have stored evidence.
 */
export const loadPolicyCandidateForIssue = async (
  organizationId: string,
  repositoryId: string,
  issueId: string,
  now: Date
): Promise<PolicyCandidate | null> => {
  const [candidate] = await loadPolicyCandidatesForIssueIds(
    organizationId,
    repositoryId,
    [issueId],
    new Map(),
    now
  );
  return candidate ?? null;
};
