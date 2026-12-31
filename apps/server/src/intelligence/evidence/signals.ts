import { prisma } from "../../repository-access.js";

import type { InboxItemDto, InboxSignalDto } from "../../inbox/types.js";
import { findingDecisions, stalenessDecisions, type DecisionRow } from "./decisions.js";
import { assessQuality } from "./quality.js";
import {
  classifyStaleness,
  STALENESS_ABANDONED_AFTER_DAYS,
  STALENESS_GRACE_DAYS
} from "./staleness.js";
import type { EvidenceEvent, EvidenceResource, StalenessState } from "./types.js";

const SIGNAL_EVENT_LIMIT = 500;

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

const loadBases = async (organizationId: string, issueIds: string[]): Promise<BaseRow[]> =>
  prisma.issue.findMany({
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

const loadComments = async (organizationId: string, issueIds: string[]) => {
  const [earliest, latest] = await Promise.all([
    prisma.issueComment.findMany({
      where: { organizationId, issueId: { in: issueIds }, deletedAt: null },
      orderBy: { remoteCreatedAt: "asc" },
      take: SIGNAL_EVENT_LIMIT,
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
      take: SIGNAL_EVENT_LIMIT,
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

const loadReviews = async (organizationId: string, issueIds: string[]) =>
  prisma.pullRequestReview.findMany({
    where: {
      organizationId,
      pullRequest: { issueId: { in: issueIds } },
      submittedAt: { not: null }
    },
    orderBy: { submittedAt: "asc" },
    take: SIGNAL_EVENT_LIMIT,
    select: {
      id: true,
      state: true,
      body: true,
      submittedAt: true,
      authorId: true,
      author: { select: { login: true } },
      pullRequest: { select: { issueId: true } }
    }
  });

const loadDecisions = async (
  organizationId: string,
  issueIds: string[]
): Promise<Map<string, DecisionRow[]>> => {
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

const responsePresence = async (
  organizationId: string,
  bases: BaseRow[]
): Promise<Set<string>> => {
  if (bases.length === 0) return new Set();
  const ids = bases.map((base) => base.id);
  const [comments, reviews] = await Promise.all([
    prisma.issueComment.findMany({
      where: { organizationId, issueId: { in: ids }, deletedAt: null },
      orderBy: { remoteCreatedAt: "asc" },
      take: 2_000,
      select: { issueId: true, authorId: true }
    }),
    prisma.pullRequestReview.findMany({
      where: {
        organizationId,
        pullRequest: { issueId: { in: ids } },
        submittedAt: { not: null }
      },
      orderBy: { submittedAt: "asc" },
      take: 2_000,
      select: {
        authorId: true,
        pullRequest: { select: { issueId: true } }
      }
    })
  ]);

  const authors = new Map(bases.map((base) => [base.id, base.author?.id ?? null]));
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

const firstContributionIds = async (
  organizationId: string,
  bases: BaseRow[]
): Promise<Set<string>> => {
  const authorIds = [...new Set(bases.map((row) => row.author?.id).filter(Boolean))] as string[];
  const repositoryIds = [...new Set(bases.map((row) => row.repositoryId))];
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
    bases
      .filter((row) => {
        if (!row.author) return false;
        const at = earliest.get(`${row.repositoryId}:${row.author.id}`);
        return at !== null && at === (row.pullRequest?.remoteCreatedAt ?? row.remoteCreatedAt).getTime();
      })
      .map((row) => row.id)
  );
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

const stalenessSignal = (
  state: StalenessState,
  confidence: InboxSignalDto["confidence"]
): InboxSignalDto | null => {
  switch (state) {
    case "waiting_for_maintainer":
      return { kind: "waiting_for_maintainer", label: "Waiting for maintainer", confidence };
    case "waiting_for_contributor":
      return { kind: "waiting_for_contributor", label: "Waiting for contributor", confidence };
    case "waiting_for_review":
      return { kind: "waiting_for_review", label: "Waiting for review", confidence };
    case "awaiting_information":
      return { kind: "awaiting_information", label: "Awaiting information", confidence };
    case "blocked":
      return { kind: "blocked", label: "Blocked", confidence };
    case "potentially_abandoned":
      return { kind: "waiting_for_maintainer", label: "Possibly abandoned", confidence };
    case "recently_active":
    case "resolved":
    case "unknown":
    case "exempt":
      return null;
  }
};

/**
 * Adds at most two quiet contextual signals to the returned inbox page.
 *
 * The scan is bounded to the page's conversation ids and uses one base read,
 * two comment samples, one review read, one decision read, and one contributor
 * history aggregate. If enrichment fails, the inbox items remain usable.
 */
export const enrichInboxSignals = async (
  organizationId: string,
  items: InboxItemDto[],
  now: Date
): Promise<InboxItemDto[]> => {
  if (items.length === 0) return items;
  const ids = items.map((item) => item.id);

  const [bases, comments, reviews, decisions] = await Promise.all([
    loadBases(organizationId, ids),
    loadComments(organizationId, ids),
    loadReviews(organizationId, ids),
    loadDecisions(organizationId, ids)
  ]);
  const firstContribution = await firstContributionIds(organizationId, bases);
  const firstTimeBases = bases.filter((base) => firstContribution.has(base.id));
  const responded = await responsePresence(organizationId, firstTimeBases);

  const baseById = new Map(bases.map((row) => [row.id, row]));
  const commentsById = new Map<string, CommentRow[]>();
  for (const comment of comments.values()) {
    const list = commentsById.get(comment.issueId) ?? [];
    list.push(comment);
    commentsById.set(comment.issueId, list);
  }
  const reviewsById = new Map<string, ReviewRow[]>();
  for (const review of reviews) {
    const list = reviewsById.get(review.pullRequest.issueId) ?? [];
    list.push(review);
    reviewsById.set(review.pullRequest.issueId, list);
  }

  return items.map((item) => {
    const base = baseById.get(item.id);
    if (!base) return item;

    const resource = toResource(
      base,
      commentsById.get(item.id) ?? [],
      reviewsById.get(item.id) ?? []
    );
    const rows = decisions.get(item.id) ?? [];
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

    const signals: InboxSignalDto[] = [];
    const waiting = stalenessSignal(staleness.state, staleness.confidence);
    if (waiting) signals.push(waiting);

    const worst = quality.findings
      .filter((finding) => finding.status === "open")
      .sort((a, b) => {
        const rank = { high: 0, moderate: 1, low: 2 };
        return rank[a.confidence] - rank[b.confidence];
      })[0];
    if (worst) {
      signals.push({
        kind: "needs_context",
        label:
          worst.code === "missing_testing_information"
            ? "Testing context missing"
            : "Needs context",
        confidence: worst.confidence
      });
    }

    if (firstContribution.has(item.id) && resource.author && !responded.has(item.id)) {
      signals.push({
        kind: "first_contribution",
        label: "First contribution",
        confidence: "high"
      });
    }

    return {
      ...item,
      // Waiting context and missing context are the two most useful row cues.
      // First-contribution status remains available in the detail drawer.
      signals: signals.slice(0, 2)
    };
  });
};
