import type { Prisma } from "@backtrack/database";
import { prisma } from "@backtrack/database";
import type { Request } from "express";
import { z } from "zod";

import { idSchema } from "@backtrack/shared";

import { ApiError } from "../errors.js";
import { parseInput } from "../http/validate.js";
import { requireRepositoryScope } from "./sync/sync.service.js";

/**
 * Read APIs for ingested GitHub data.
 *
 * Every query is constrained by the organization id resolved from the path plus
 * a verified membership check, and then by `repositoryId` which was itself
 * resolved inside that organization. A repository id from another workspace can
 * never return rows.
 *
 * BigInt values are converted to decimal strings before serialization; Prisma
 * BigInt values are never handed to `res.json`.
 */

/** Serializes BigInt as a decimal string, recursively and safely. */
export const serializeBigInts = <T>(value: T): unknown => {
  if (typeof value === "bigint") {
    return value.toString();
  }

  if (Array.isArray(value)) {
    return value.map((item) => serializeBigInts(item));
  }

  if (value instanceof Date) {
    return value;
  }

  if (value !== null && typeof value === "object") {
    const output: Record<string, unknown> = {};

    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output[key] = serializeBigInts(entry);
    }

    return output;
  }

  return value;
};

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0)
});

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

const paginate = <T>(
  items: T[],
  total: number,
  limit: number,
  offset: number
): Page<T> => ({
  items,
  total,
  limit,
  offset,
  hasMore: offset + items.length < total
});

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

export const sortSchema = z
  .enum(["updated_desc", "created_desc", "created_asc"])
  .default("updated_desc");

export const issueQuerySchema = paginationSchema.extend({
  state: z.enum(["open", "closed", "all"]).default("all"),
  sort: sortSchema,
  label: z.string().min(1).max(100).optional(),
  author: z.string().min(1).max(100).optional(),
  assignee: z.string().min(1).max(100).optional(),
  since: z.string().datetime({ offset: true }).optional(),
  search: z.string().min(1).max(200).optional(),
  /** Exclude PR-backed issues (the default) or return only them. */
  kind: z.enum(["issues", "pulls", "all"]).default("issues")
});

export const listIssues = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
) => {
  const query = parseInput(issueQuerySchema, rawQuery);
  const repository = await requireRepositoryScope(request, organizationId, repositoryId);

  const where: Prisma.IssueWhereInput = {
    organizationId,
    repositoryId: repository.id,
    deletedAt: null
  };

  if (query.state !== "all") {
    where.state = query.state === "open" ? "OPEN" : "CLOSED";
  }

  if (query.kind === "issues") {
    where.pullRequest = { is: null };
  } else if (query.kind === "pulls") {
    where.pullRequest = { isNot: null };
  }

  if (query.since) {
    where.remoteUpdatedAt = { gte: new Date(query.since) };
  }

  if (query.search) {
    where.OR = [
      { title: { contains: query.search, mode: "insensitive" } },
      { body: { contains: query.search, mode: "insensitive" } }
    ];
  }

  if (query.label) {
    where.labels = {
      some: { label: { name: { equals: query.label, mode: "insensitive" } } }
    };
  }

  if (query.author) {
    where.author = { login: { equals: query.author, mode: "insensitive" } };
  }

  if (query.assignee) {
    where.assignees = {
      some: { actor: { login: { equals: query.assignee, mode: "insensitive" } } }
    };
  }

  const orderBy =
    query.sort === "created_desc"
      ? { remoteCreatedAt: "desc" as const }
      : query.sort === "created_asc"
        ? { remoteCreatedAt: "asc" as const }
        : { remoteUpdatedAt: "desc" as const };

  const [rows, total] = await Promise.all([
    prisma.issue.findMany({
      where,
      orderBy,
      skip: query.offset,
      take: query.limit,
      select: {
        id: true,
        number: true,
        title: true,
        state: true,
        stateReason: true,
        locked: true,
        commentsCount: true,
        htmlUrl: true,
        remoteCreatedAt: true,
        remoteUpdatedAt: true,
        remoteClosedAt: true,
        githubIssueId: true,
        author: { select: { login: true, avatarUrl: true, accountType: true } },
        assignees: {
          select: { actor: { select: { login: true, avatarUrl: true } } }
        },
        labels: {
          select: { label: { select: { name: true, color: true } } }
        },
        milestone: { select: { title: true, state: true, dueOn: true } },
        pullRequest: { select: { id: true, draft: true, merged: true } }
      }
    }),
    prisma.issue.count({ where })
  ]);

  return paginate(serializeBigInts(rows) as unknown[], total, query.limit, query.offset);
};

// ---------------------------------------------------------------------------
// Pull requests
// ---------------------------------------------------------------------------

export const pullQuerySchema = paginationSchema.extend({
  state: z.enum(["open", "closed", "merged", "all"]).default("all"),
  sort: sortSchema,
  author: z.string().min(1).max(100).optional(),
  draft: z.enum(["true", "false"]).optional(),
  base: z.string().min(1).max(200).optional(),
  head: z.string().min(1).max(200).optional(),
  since: z.string().datetime({ offset: true }).optional()
});

export const listPullRequests = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
) => {
  const query = parseInput(pullQuerySchema, rawQuery);
  const repository = await requireRepositoryScope(request, organizationId, repositoryId);

  const where: Prisma.PullRequestWhereInput = {
    organizationId,
    repositoryId: repository.id,
    deletedAt: null
  };

  if (query.state !== "all") {
    where.state =
      query.state === "open"
        ? "OPEN"
        : query.state === "merged"
          ? "MERGED"
          : "CLOSED";
  }

  if (query.draft) {
    where.draft = query.draft === "true";
  }

  if (query.base) {
    where.baseRef = query.base;
  }

  if (query.head) {
    where.headRef = query.head;
  }

  if (query.since) {
    where.remoteUpdatedAt = { gte: new Date(query.since) };
  }

  if (query.author) {
    where.author = { login: { equals: query.author, mode: "insensitive" } };
  }

  const orderBy =
    query.sort === "created_desc"
      ? { remoteCreatedAt: "desc" as const }
      : query.sort === "created_asc"
        ? { remoteCreatedAt: "asc" as const }
        : { remoteUpdatedAt: "desc" as const };

  const [rows, total] = await Promise.all([
    prisma.pullRequest.findMany({
      where,
      orderBy,
      skip: query.offset,
      take: query.limit,
      select: {
        id: true,
        githubPullRequestId: true,
        state: true,
        draft: true,
        merged: true,
        mergedAt: true,
        baseRef: true,
        headRef: true,
        additions: true,
        deletions: true,
        changedFiles: true,
        commitsCount: true,
        reviewCommentsCount: true,
        htmlUrl: true,
        remoteCreatedAt: true,
        remoteUpdatedAt: true,
        author: { select: { login: true, avatarUrl: true, accountType: true } },
        issue: {
          select: {
            id: true,
            number: true,
            title: true,
            commentsCount: true,
            labels: { select: { label: { select: { name: true, color: true } } } }
          }
        }
      }
    }),
    prisma.pullRequest.count({ where })
  ]);

  return paginate(serializeBigInts(rows) as unknown[], total, query.limit, query.offset);
};

// ---------------------------------------------------------------------------
// Contributors
// ---------------------------------------------------------------------------

export const contributorQuerySchema = paginationSchema.extend({
  includeBots: z.enum(["true", "false"]).default("false")
});

export const listContributors = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
) => {
  const query = parseInput(contributorQuerySchema, rawQuery);
  const repository = await requireRepositoryScope(request, organizationId, repositoryId);

  const where: Prisma.RepositoryContributorWhereInput = {
    organizationId,
    repositoryId: repository.id,
    ...(query.includeBots === "true"
      ? {}
      : { actor: { accountType: { not: "BOT" } } })
  };

  const [rows, total] = await Promise.all([
    prisma.repositoryContributor.findMany({
      where,
      orderBy: [{ lastSeenAt: "desc" }],
      skip: query.offset,
      take: query.limit,
      select: {
        firstSeenAt: true,
        lastSeenAt: true,
        issuesOpened: true,
        pullRequestsOpened: true,
        reviewsSubmitted: true,
        commentsCreated: true,
        commitsAuthored: true,
        actor: {
          select: {
            githubId: true,
            login: true,
            avatarUrl: true,
            accountType: true
          }
        }
      }
    }),
    prisma.repositoryContributor.count({ where })
  ]);

  return paginate(serializeBigInts(rows) as unknown[], total, query.limit, query.offset);
};

// ---------------------------------------------------------------------------
// Activity feed
// ---------------------------------------------------------------------------

export const ACTIVITY_KINDS = [
  "issue_opened",
  "issue_closed",
  "pull_request_opened",
  "pull_request_merged",
  "comment",
  "review"
] as const;

export const activityQuerySchema = paginationSchema.extend({
  kind: z.enum(["all", ...ACTIVITY_KINDS]).default("all"),
  since: z.string().datetime({ offset: true }).optional()
});

export interface ActivityItem {
  kind: string;
  occurredAt: Date;
  repositoryId: string;
  actorLogin: string | null;
  actorId: string | null;
  subject: {
    type: "issue" | "pull_request" | "comment" | "review";
    id: string;
    number: number | null;
    title: string | null;
    url: string | null;
  };
}

/**
 * Normalized activity feed assembled from persisted rows.
 *
 * Deliberately timestamp-driven rather than a separate event log: the domain
 * tables are already the source of truth, so the feed cannot drift from them.
 */
export const listActivity = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
) => {
  const query = parseInput(activityQuerySchema, rawQuery);
  const repository = await requireRepositoryScope(request, organizationId, repositoryId);

  const since = query.since ? new Date(query.since) : undefined;
  const take = query.limit + query.offset;

  const wants = (kind: string): boolean =>
    query.kind === "all" || query.kind === kind;

  const timeFilter = since ? { gte: since } : undefined;

  const [issues, pulls, comments, reviews] = await Promise.all([
    wants("issue_opened") || wants("issue_closed")
      ? prisma.issue.findMany({
          where: {
            organizationId,
            repositoryId: repository.id,
            deletedAt: null,
            pullRequest: { is: null },
            ...(timeFilter ? { remoteCreatedAt: timeFilter } : {})
          },
          orderBy: { remoteCreatedAt: "desc" },
          take,
          select: {
            id: true,
            number: true,
            title: true,
            htmlUrl: true,
            state: true,
            remoteCreatedAt: true,
            remoteClosedAt: true,
            authorId: true,
            author: { select: { login: true } }
          }
        })
      : Promise.resolve([]),
    wants("pull_request_opened") || wants("pull_request_merged")
      ? prisma.pullRequest.findMany({
          where: {
            organizationId,
            repositoryId: repository.id,
            deletedAt: null,
            ...(timeFilter ? { remoteCreatedAt: timeFilter } : {})
          },
          orderBy: { remoteCreatedAt: "desc" },
          take,
          select: {
            id: true,
            mergedAt: true,
            htmlUrl: true,
            remoteCreatedAt: true,
            authorId: true,
            author: { select: { login: true } },
            issue: { select: { number: true, title: true } }
          }
        })
      : Promise.resolve([]),
    wants("comment")
      ? prisma.issueComment.findMany({
          where: {
            organizationId,
            repositoryId: repository.id,
            deletedAt: null,
            ...(timeFilter ? { remoteCreatedAt: timeFilter } : {})
          },
          orderBy: { remoteCreatedAt: "desc" },
          take,
          select: {
            id: true,
            htmlUrl: true,
            remoteCreatedAt: true,
            authorId: true,
            author: { select: { login: true } },
            issue: { select: { number: true, title: true } }
          }
        })
      : Promise.resolve([]),
    wants("review")
      ? prisma.pullRequestReview.findMany({
          where: {
            organizationId,
            repositoryId: repository.id,
            ...(timeFilter ? { submittedAt: timeFilter } : {})
          },
          orderBy: { submittedAt: "desc" },
          take,
          select: {
            id: true,
            state: true,
            htmlUrl: true,
            submittedAt: true,
            authorId: true,
            author: { select: { login: true } },
            pullRequest: {
              select: {
                id: true,
                htmlUrl: true,
                issue: { select: { number: true, title: true } }
              }
            }
          }
        })
      : Promise.resolve([])
  ]);

  const items: ActivityItem[] = [];

  for (const issue of issues) {
    if (wants("issue_opened")) {
      items.push({
        kind: "issue_opened",
        occurredAt: issue.remoteCreatedAt,
        repositoryId: repository.id,
        actorLogin: issue.author?.login ?? null,
        actorId: issue.authorId,
        subject: {
          type: "issue",
          id: issue.id,
          number: issue.number,
          title: issue.title,
          url: issue.htmlUrl
        }
      });
    }

    if (wants("issue_closed") && issue.remoteClosedAt) {
      items.push({
        kind: "issue_closed",
        occurredAt: issue.remoteClosedAt,
        repositoryId: repository.id,
        actorLogin: issue.author?.login ?? null,
        actorId: issue.authorId,
        subject: {
          type: "issue",
          id: issue.id,
          number: issue.number,
          title: issue.title,
          url: issue.htmlUrl
        }
      });
    }
  }

  for (const pull of pulls) {
    if (wants("pull_request_opened")) {
      items.push({
        kind: "pull_request_opened",
        occurredAt: pull.remoteCreatedAt,
        repositoryId: repository.id,
        actorLogin: pull.author?.login ?? null,
        actorId: pull.authorId,
        subject: {
          type: "pull_request",
          id: pull.id,
          number: pull.issue.number,
          title: pull.issue.title,
          url: pull.htmlUrl
        }
      });
    }

    if (wants("pull_request_merged") && pull.mergedAt) {
      items.push({
        kind: "pull_request_merged",
        occurredAt: pull.mergedAt,
        repositoryId: repository.id,
        actorLogin: pull.author?.login ?? null,
        actorId: pull.authorId,
        subject: {
          type: "pull_request",
          id: pull.id,
          number: pull.issue.number,
          title: pull.issue.title,
          url: pull.htmlUrl
        }
      });
    }
  }

  for (const comment of comments) {
    items.push({
      kind: "comment",
      occurredAt: comment.remoteCreatedAt,
      repositoryId: repository.id,
      actorLogin: comment.author?.login ?? null,
      actorId: comment.authorId,
      subject: {
        type: "comment",
        id: comment.id,
        number: comment.issue.number,
        title: comment.issue.title,
        url: comment.htmlUrl
      }
    });
  }

  for (const review of reviews) {
    items.push({
      kind: "review",
      occurredAt: review.submittedAt ?? new Date(0),
      repositoryId: repository.id,
      actorLogin: review.author?.login ?? null,
      actorId: review.authorId,
      subject: {
        type: "review",
        id: review.id,
        number: review.pullRequest.issue.number,
        title: review.pullRequest.issue.title,
        url: review.htmlUrl ?? review.pullRequest.htmlUrl
      }
    });
  }

  items.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());

  const page = items.slice(query.offset, query.offset + query.limit);

  return paginate(page, items.length, query.limit, query.offset);
};

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

export const metricsQuerySchema = z.object({
  window: z.string().regex(/^\d+d$/).default("30d"),
  /** `latest` returns the newest snapshot; `history` returns a series. */
  mode: z.enum(["latest", "history"]).default("latest"),
  limit: z.coerce.number().int().min(1).max(365).default(30)
});

export const getMetrics = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
) => {
  const query = parseInput(metricsQuerySchema, rawQuery);
  const repository = await requireRepositoryScope(request, organizationId, repositoryId);

  if (query.mode === "history") {
    const rows = await prisma.repositoryMetricSnapshot.findMany({
      where: {
        organizationId,
        repositoryId: repository.id,
        window: query.window
      },
      orderBy: { snapshotDate: "desc" },
      take: query.limit
    });

    return { repositoryId: repository.id, window: query.window, snapshots: rows };
  }

  const latest = await prisma.repositoryMetricSnapshot.findFirst({
    where: {
      organizationId,
      repositoryId: repository.id,
      window: query.window
    },
    orderBy: { snapshotDate: "desc" }
  });

  if (!latest) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      "No metrics snapshot exists yet for this repository"
    );
  }

  return latest;
};

export const parseRepositoryIdParam = (value: unknown): string =>
  parseInput(idSchema, value);
