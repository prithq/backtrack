import { prisma } from "../repository-access.js";
import { type Prisma } from "@backtrack/database";
import type { Request } from "express";

import { ApiError } from "../errors.js";
import { requireMembership } from "../auth/workspace.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import { parseInput } from "../http/validate.js";
import {
  issueFiltersSchema,
  pullFiltersSchema,
  type SavedViewFilters
} from "../views/schemas.js";
import {
  applyWorkflow,
  compareInboxItems,
  decodeInboxCursor,
  encodeInboxCursor,
  isAfterCursor,
  summarizeInbox,
  workflowMatches,
  type WorkflowRow
} from "./ranking.js";
import { inboxListQuerySchema, type InboxListQuery } from "./schemas.js";
import {
  buildInboxItems,
  inboxCapabilities,
  INBOX_SCAN_LIMIT,
  issueSelect,
  pullSelect,
  repositoryOptions,
  repositorySelect
} from "./source.js";
import { enrichInboxSignals } from "../intelligence/evidence/signals.js";
import type { InboxPageDto } from "./types.js";

export interface ResolvedInboxQuery extends InboxListQuery {
  repositoryIds?: string[];
}

/** Reuse saved issue/PR filters without letting a view widen workspace access. */
export const resolveInboxQuery = async (
  organizationId: string,
  userId: string,
  rawQuery: unknown
): Promise<ResolvedInboxQuery> => {
  const query = parseInput(inboxListQuerySchema, rawQuery);
  if (!query.view) return query;

  const view = await prisma.savedView.findFirst({
    where: {
      id: query.view,
      organizationId,
      OR: [{ visibility: "WORKSPACE" }, { ownerUserId: userId }]
    },
    select: { surface: true, filters: true, repositoryId: true }
  });
  if (!view) throw new ApiError(404, "NOT_FOUND", "Saved view not found");

  const filters = (view.surface === "ISSUES"
    ? issueFiltersSchema
    : pullFiltersSchema).parse(view.filters) as SavedViewFilters;

  return {
    ...query,
    kind: view.surface === "ISSUES" ? "issue" : "pull",
    repositoryIds: filters.repositoryIds,
    repositoryId: query.repositoryId ?? view.repositoryId ?? undefined,
    search: query.search ?? filters.search,
    assignee: query.assignee ?? ("assignee" in filters ? filters.assignee : undefined),
    label: query.label ?? ("label" in filters ? filters.label : undefined)
  };
};

const assertRepositories = async (
  organizationId: string,
  query: ResolvedInboxQuery
): Promise<void> => {
  const ids = [
    ...new Set([
      ...(query.repositoryId ? [query.repositoryId] : []),
      ...(query.repositoryIds ?? [])
    ])
  ];
  if (ids.length === 0) return;

  const count = await prisma.repository.count({
    where: { organizationId, id: { in: ids } }
  });
  if (count !== ids.length) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "One or more repositories do not belong to this workspace"
    );
  }
};

export const loadInboxSource = async (
  organizationId: string,
  query: ResolvedInboxQuery
) => {
  await assertRepositories(organizationId, query);

  const repositoryFilter = {
    ...(query.repositoryId ? { id: query.repositoryId } : {}),
    ...(query.repositoryIds?.length ? { id: { in: query.repositoryIds } } : {})
  } satisfies Prisma.RepositoryWhereInput;

  const repositoryIdFilter = {
    ...(query.repositoryId ? { repositoryId: query.repositoryId } : {}),
    ...(query.repositoryIds?.length
      ? { repositoryId: { in: query.repositoryIds } }
      : {})
  };

  const [repositories, issues, pulls] = await Promise.all([
    prisma.repository.findMany({
      where: { organizationId, ...repositoryFilter },
      orderBy: { fullName: "asc" },
      take: INBOX_SCAN_LIMIT,
      select: repositorySelect
    }),
    query.kind === "pull"
      ? Promise.resolve([])
      : prisma.issue.findMany({
          where: {
            organizationId,
            ...repositoryIdFilter,
            deletedAt: null,
            state: "OPEN",
            pullRequest: { is: null },
            ...(query.assignee
              ? {
                  assignees: {
                    some: {
                      actor: { login: { equals: query.assignee, mode: "insensitive" } }
                    }
                  }
                }
              : {}),
            ...(query.label
              ? {
                  labels: {
                    some: {
                      label: { name: { equals: query.label, mode: "insensitive" } }
                    }
                  }
                }
              : {}),
            ...(query.search
              ? { title: { contains: query.search, mode: "insensitive" } }
              : {})
          },
          orderBy: [{ remoteCreatedAt: "asc" }, { id: "asc" }],
          take: INBOX_SCAN_LIMIT,
          select: issueSelect
        }),
    query.kind === "issue"
      ? Promise.resolve([])
      : prisma.pullRequest.findMany({
          where: {
            organizationId,
            ...repositoryIdFilter,
            deletedAt: null,
            state: "OPEN",
            ...(query.assignee
              ? {
                  issue: {
                    assignees: {
                      some: {
                        actor: { login: { equals: query.assignee, mode: "insensitive" } }
                      }
                    }
                  }
                }
              : {}),
            ...(query.label
              ? {
                  issue: {
                    labels: {
                      some: {
                        label: { name: { equals: query.label, mode: "insensitive" } }
                      }
                    }
                  }
                }
              : {}),
            ...(query.search
              ? { issue: { title: { contains: query.search, mode: "insensitive" } } }
              : {})
          },
          orderBy: [{ remoteCreatedAt: "asc" }, { id: "asc" }],
          take: INBOX_SCAN_LIMIT,
          select: pullSelect
        })
  ]);

  return { repositories, issues, pulls };
};

export const loadWorkflowRows = async (
  organizationId: string,
  userId: string,
  issueIds: string[]
): Promise<Map<string, WorkflowRow>> => {
  if (issueIds.length === 0) return new Map();

  const rows = await prisma.inboxItemState.findMany({
    where: { organizationId, userId, issueId: { in: issueIds } },
    select: {
      issueId: true,
      state: true,
      deferUntil: true,
      dismissedReason: true,
      dismissedSeverity: true,
      dismissedReasonCode: true,
      updatedAt: true
    }
  });

  return new Map(rows.map((row) => [row.issueId, row]));
};

export const listInbox = async (
  request: Request,
  organizationId: string,
  rawQuery: unknown
): Promise<InboxPageDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const query = await resolveInboxQuery(organizationId, context.user.id, rawQuery);
  const now = new Date();
  const source = await loadInboxSource(organizationId, query);
  const built = buildInboxItems(source, now);
  const workflow = await loadWorkflowRows(
    organizationId,
    context.user.id,
    built.map((item) => item.id)
  );
  const withWorkflow = built.map((item) =>
    applyWorkflow(item, workflow.get(item.id), now)
  );
  const summary = summarizeInbox(withWorkflow);

  const filtered = withWorkflow.filter(
    (item) =>
      (!query.severity || item.severity === query.severity) &&
      workflowMatches(item, query.state)
  );
  const cursor = decodeInboxCursor(query.cursor);
  const ordered = (cursor
    ? filtered.filter((item) => isAfterCursor(item, cursor))
    : filtered
  ).sort(compareInboxItems);

  const page = ordered.slice(0, query.limit + 1);
  const returned = page.slice(0, query.limit);

  // Contextual signals are bounded to the returned page. A failure must never
  // make the inbox unavailable; the items remain readable without signals.
  let items = returned;
  try {
    items = await enrichInboxSignals(organizationId, returned, now);
  } catch {
    items = returned;
  }

  return {
    organizationId,
    generatedAt: now.toISOString(),
    items,
    nextCursor:
      page.length > query.limit && returned.length > 0
        ? encodeInboxCursor(returned.at(-1)!)
        : null,
    summary,
    summaryComplete:
      source.issues.length < INBOX_SCAN_LIMIT && source.pulls.length < INBOX_SCAN_LIMIT,
    capabilities: inboxCapabilities(source.repositories, now),
    repositories: repositoryOptions(source.repositories),
    scan: {
      repositoriesScanned: source.repositories.length,
      issuesScanned: source.issues.length,
      pullsScanned: source.pulls.length,
      truncated:
        source.issues.length >= INBOX_SCAN_LIMIT ||
        source.pulls.length >= INBOX_SCAN_LIMIT
    },
    metadata: {
      version: "maintenance-inbox/v1",
      ordering: [
        "severity: now, soon, watch",
        "age: older before newer within severity",
        "issues before pull requests, then repository full name, number, and stable id"
      ],
      limitations: [
        "Priority comes only from the existing attention rules. No check state, blocking relationship, contributor reputation, effort estimate, or AI ranking is inferred.",
        "Candidate reads are capped at 1000 open issues and 1000 open pull requests. When the cap is reached the response says so instead of claiming a complete count.",
        "A personal deferral is a reminder to this member. It never closes, labels, or otherwise changes the GitHub resource.",
        "Contextual row signals are bounded to the returned page and are omitted if the analysis cannot complete. The inbox remains usable without them."
      ]
    }
  };
};
