import { env } from "@backtrack/config";
import { prisma, type PrismaClient } from "@backtrack/database";
import type { Request } from "express";
import { z } from "zod";

import { ApiError } from "../errors.js";
import { parseInput } from "../http/validate.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import { requireMembership } from "../auth/workspace.js";
import {
  attentionRules,
  computeAttention,
  summarizeAttention,
  type AttentionIssueInput,
  type AttentionPullInput,
  type AttentionRepositoryInput
} from "./attention.js";
import {
  buildHealthAssessment,
  buildHealthHistoryPoint,
  computeHealth,
  healthMetadata,
  healthWarnings,
  isSnapshotStale,
  MAX_HEALTH_HISTORY,
  snapshotAgeDays,
  STALE_SNAPSHOT_AFTER_DAYS
} from "./health.js";
import type {
  AttentionItemDto,
  AttentionRuleDto,
  AttentionScanDto,
  HealthDataQualityDto,
  HealthLabel,
  HealthRepositoryRefDto,
  HealthStatus,
  IntelligenceMetadataDto,
  RepositoryAttentionDto,
  RepositoryHealthDto,
  WorkspaceAttentionDto,
  WorkspaceHealthDto,
  WorkspaceHealthRepositoryDto
} from "./types.js";

/**
 * Read service for the maintenance intelligence surface.
 *
 * All repository-scoped reads verify membership first, then constrain by
 * organizationId + repositoryId. Workspace reads use bounded aggregate queries:
 * two queries for latest snapshots, and at most three for the attention ledger.
 * No route exposes Prisma rows directly.
 */

const DAY_SECONDS = 86_400;
const DAY_MS = DAY_SECONDS * 1_000;
const ATTENTION_SCAN_LIMIT = 1_000;

/** Repository metadata older than two reconciliation intervals is flagged. */
export const METADATA_STALE_HOURS = Math.max(
  2,
  env.GITHUB_RECONCILE_INTERVAL_HOURS * 2
);

export const healthQuerySchema = z.object({
  window: z.enum(["30d", "90d", "all"]).default("90d"),
  historyLimit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_HEALTH_HISTORY)
    .default(90)
});

export const attentionQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50)
});

export type HealthQuery = z.infer<typeof healthQuerySchema>;
export type AttentionQuery = z.infer<typeof attentionQuerySchema>;

type RepositoryRow = {
  id: string;
  name: string;
  fullName: string;
  availability: string;
  isActive: boolean;
  isArchived: boolean;
  lastSyncedAt: Date | null;
  lastSuccessfulSyncAt: Date | null;
  installation: { status: string };
};

type SnapshotRow = {
  repositoryId: string;
  snapshotDate: Date;
  calculatedAt: Date;
  openIssues: number;
  closedIssuesInPeriod: number;
  staleOpenIssues: number;
  unassignedOpenIssues: number;
  openPullRequests: number;
  draftPullRequests: number;
  staleOpenPullRequests: number;
  avgIssueFirstResponseSeconds: number | null;
  avgPullRequestFirstReviewSeconds: number | null;
  avgPullRequestMergeCycleSeconds: number | null;
  activeContributors30d: number;
};

const toRepositoryState = (
  repository: RepositoryRow
): HealthRepositoryRefDto["state"] => {
  if (repository.availability === "REMOVED") return "removed";
  if (repository.availability === "SUSPENDED") return "paused";
  if (repository.installation.status !== "ACTIVE") return "paused";

  if (!repository.isActive) {
    return repository.lastSuccessfulSyncAt || repository.lastSyncedAt
      ? "paused"
      : "never-synced";
  }

  return repository.lastSuccessfulSyncAt ? "current" : "never-synced";
};

const toRepositoryRef = (repository: RepositoryRow): HealthRepositoryRefDto => ({
  id: repository.id,
  name: repository.name,
  fullName: repository.fullName,
  state: toRepositoryState(repository),
  availability: repository.availability,
  isActive: repository.isActive,
  lastSuccessfulSyncAt: repository.lastSuccessfulSyncAt?.toISOString() ?? null
});

const metadataIsStale = (repository: RepositoryRow, now: Date): boolean => {
  if (!repository.lastSyncedAt) return false;
  const ageHours = (now.getTime() - repository.lastSyncedAt.getTime()) / 3_600_000;
  return ageHours > METADATA_STALE_HOURS;
};

const toHealthStatus = (
  hasSnapshot: boolean,
  isStale: boolean,
  confidence: number,
  state: HealthRepositoryRefDto["state"]
): HealthStatus => {
  if (!hasSnapshot) return "empty";
  if (isStale || state !== "current") return "stale";
  if (confidence < 100) return "partial";
  return "ready";
};

const snapshotToInput = (snapshot: SnapshotRow) => ({
  openIssues: snapshot.openIssues,
  closedIssuesInPeriod: snapshot.closedIssuesInPeriod,
  staleOpenIssues: snapshot.staleOpenIssues,
  unassignedOpenIssues: snapshot.unassignedOpenIssues,
  openPullRequests: snapshot.openPullRequests,
  draftPullRequests: snapshot.draftPullRequests,
  staleOpenPullRequests: snapshot.staleOpenPullRequests,
  avgIssueFirstResponseSeconds: snapshot.avgIssueFirstResponseSeconds,
  avgPullRequestFirstReviewSeconds: snapshot.avgPullRequestFirstReviewSeconds,
  avgPullRequestMergeCycleSeconds: snapshot.avgPullRequestMergeCycleSeconds,
  activeContributors30d: snapshot.activeContributors30d,
  snapshotDate: snapshot.snapshotDate,
  calculatedAt: snapshot.calculatedAt
});

const snapshotSelect = {
  repositoryId: true,
  snapshotDate: true,
  calculatedAt: true,
  openIssues: true,
  closedIssuesInPeriod: true,
  staleOpenIssues: true,
  unassignedOpenIssues: true,
  openPullRequests: true,
  draftPullRequests: true,
  staleOpenPullRequests: true,
  avgIssueFirstResponseSeconds: true,
  avgPullRequestFirstReviewSeconds: true,
  avgPullRequestMergeCycleSeconds: true,
  activeContributors30d: true
} as const;

const loadRepository = async (
  request: Request,
  organizationId: string,
  repositoryId: string
): Promise<RepositoryRow> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, organizationId },
    select: {
      id: true,
      name: true,
      fullName: true,
      availability: true,
      isActive: true,
      isArchived: true,
      lastSyncedAt: true,
      lastSuccessfulSyncAt: true,
      installation: { select: { status: true } }
    }
  });

  if (!repository) {
    throw new ApiError(404, "NOT_FOUND", "Repository not found");
  }

  return repository;
};

const loadWorkspaceRepositories = async (
  organizationId: string
): Promise<RepositoryRow[]> => {
  return prisma.repository.findMany({
    where: { organizationId },
    orderBy: { fullName: "asc" },
    select: {
      id: true,
      name: true,
      fullName: true,
      availability: true,
      isActive: true,
      isArchived: true,
      lastSyncedAt: true,
      lastSuccessfulSyncAt: true,
      installation: { select: { status: true } }
    }
  });
};

const loadLatestSnapshots = async (
  client: PrismaClient,
  organizationId: string,
  repositoryIds: string[]
): Promise<Map<string, SnapshotRow>> => {
  if (repositoryIds.length === 0) return new Map();

  const latestDates = await client.repositoryMetricSnapshot.groupBy({
    by: ["repositoryId"],
    where: {
      organizationId,
      window: "30d",
      repositoryId: { in: repositoryIds }
    },
    _max: { snapshotDate: true }
  });

  const conditions = latestDates.flatMap((entry) =>
    entry._max.snapshotDate
      ? [{ repositoryId: entry.repositoryId, snapshotDate: entry._max.snapshotDate }]
      : []
  );

  if (conditions.length === 0) return new Map();

  const rows = await client.repositoryMetricSnapshot.findMany({
    where: { organizationId, window: "30d", OR: conditions },
    select: snapshotSelect
  });

  return new Map(rows.map((row) => [row.repositoryId, row]));
};

const buildRepositoryHealth = (
  repository: RepositoryRow,
  latest: SnapshotRow | null,
  history: SnapshotRow[],
  now: Date
): RepositoryHealthDto => {
  const repositoryRef = toRepositoryRef(repository);
  const assessment = latest ? buildHealthAssessment(snapshotToInput(latest)) : null;
  const computed = latest ? computeHealth(snapshotToInput(latest)) : null;
  const isStale = latest ? isSnapshotStale(latest.snapshotDate, now) : false;
  const staleMetadata = metadataIsStale(repository, now);

  const warnings = healthWarnings({
    hasSnapshot: Boolean(latest),
    isStale,
    missingSignals: computed?.missingSignals ?? [],
    openIssues: latest?.openIssues ?? 0,
    repositoryState: repositoryRef.state,
    metadataStale: staleMetadata
  });

  const dataQuality: HealthDataQualityDto = {
    latestSnapshotDate: latest?.snapshotDate.toISOString() ?? null,
    snapshotAgeDays: latest ? snapshotAgeDays(latest.snapshotDate, now) : null,
    staleAfterDays: STALE_SNAPSHOT_AFTER_DAYS,
    isStale,
    confidence: computed?.confidence ?? 0,
    missingSignals: computed?.missingSignals ?? []
  };

  return {
    repository: repositoryRef,
    window: "90d",
    generatedAt: now.toISOString(),
    status: toHealthStatus(
      Boolean(latest),
      isStale,
      computed?.confidence ?? 0,
      repositoryRef.state
    ),
    latest: assessment,
    history: [...history]
      .reverse()
      .map((snapshot) => buildHealthHistoryPoint(snapshotToInput(snapshot))),
    dataQuality,
    warnings,
    metadata: healthMetadata()
  };
};

export const getRepositoryHealth = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
): Promise<RepositoryHealthDto> => {
  const query = parseInput(healthQuerySchema, rawQuery);
  const repository = await loadRepository(request, organizationId, repositoryId);
  const now = new Date();

  const cutoff =
    query.window === "all"
      ? null
      : new Date(now.getTime() - Number.parseInt(query.window, 10) * DAY_MS);

  const [latest, history] = await Promise.all([
    prisma.repositoryMetricSnapshot.findFirst({
      where: { organizationId, repositoryId, window: "30d" },
      orderBy: { snapshotDate: "desc" },
      select: snapshotSelect
    }),
    prisma.repositoryMetricSnapshot.findMany({
      where: {
        organizationId,
        repositoryId,
        window: "30d",
        ...(cutoff ? { snapshotDate: { gte: cutoff } } : {})
      },
      orderBy: { snapshotDate: "desc" },
      take: query.historyLimit,
      select: snapshotSelect
    })
  ]);

  const result = buildRepositoryHealth(repository, latest, history, now);
  return { ...result, window: query.window };
};

const median = (scores: number[]): number | null => {
  if (scores.length === 0) return null;
  const sorted = [...scores].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1]! + sorted[middle]!) / 2)
    : sorted[middle]!;
};

export const getWorkspaceHealth = async (
  request: Request,
  organizationId: string
): Promise<WorkspaceHealthDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const now = new Date();
  const repositories = await loadWorkspaceRepositories(organizationId);
  const latestSnapshots = await loadLatestSnapshots(
    prisma,
    organizationId,
    repositories.map((repository) => repository.id)
  );

  const labelCounts: Record<HealthLabel, number> = {
    Healthy: 0,
    Steady: 0,
    Strained: 0,
    "At risk": 0
  };

  const rows: WorkspaceHealthRepositoryDto[] = repositories.map((repository) => {
    const latest = latestSnapshots.get(repository.id) ?? null;
    const computed = latest ? computeHealth(snapshotToInput(latest)) : null;
    const state = toRepositoryState(repository);
    const isStale = latest ? isSnapshotStale(latest.snapshotDate, now) : false;
    const warnings = healthWarnings({
      hasSnapshot: Boolean(latest),
      isStale,
      missingSignals: computed?.missingSignals ?? [],
      openIssues: latest?.openIssues ?? 0,
      repositoryState: state,
      metadataStale: metadataIsStale(repository, now)
    });
    const status = toHealthStatus(
      Boolean(latest),
      isStale,
      computed?.confidence ?? 0,
      state
    );

    if (computed) labelCounts[computed.label] += 1;

    return {
      repository: toRepositoryRef(repository),
      status,
      score: computed?.score ?? null,
      label: computed?.label ?? null,
      confidence: computed?.confidence ?? 0,
      openIssues: latest?.openIssues ?? 0,
      openPullRequests: latest?.openPullRequests ?? 0,
      staleOpenIssues: latest?.staleOpenIssues ?? 0,
      warnings: warnings.map((warning) => warning.code)
    };
  });

  const scores = rows
    .map((row) => row.score)
    .filter((score): score is number => score !== null);
  const emptyRepositories = rows.filter((row) => row.status === "empty").length;
  const staleRepositories = rows.filter((row) => row.status === "stale").length;
  const partialRepositories = rows.filter((row) => row.status === "partial").length;

  return {
    organizationId,
    generatedAt: now.toISOString(),
    status:
      scores.length === 0
        ? "empty"
        : staleRepositories > 0 || partialRepositories > 0 || emptyRepositories > 0
          ? "partial"
          : "ready",
    repositories: rows,
    summary: {
      totalRepositories: rows.length,
      scoredRepositories: scores.length,
      emptyRepositories,
      staleRepositories,
      partialRepositories,
      medianScore: median(scores),
      meanScore:
        scores.length > 0
          ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length)
          : null,
      openIssues: rows.reduce((sum, row) => sum + row.openIssues, 0),
      openPullRequests: rows.reduce((sum, row) => sum + row.openPullRequests, 0),
      labelCounts
    },
    metadata: healthMetadata()
  };
};

interface AttentionSource {
  repositories: RepositoryRow[];
  issues: {
    repositoryId: string;
    id: string;
    number: number;
    title: string;
    htmlUrl: string;
    state: string;
    remoteCreatedAt: Date;
    remoteUpdatedAt: Date;
    assignees: { actor: { login: string } }[];
    labels: { label: { name: string } }[];
  }[];
  pulls: {
    repositoryId: string;
    id: string;
    htmlUrl: string;
    state: string;
    draft: boolean;
    remoteCreatedAt: Date;
    issue: {
      number: number;
      title: string;
      labels: { label: { name: string } }[];
    };
  }[];
}

const loadAttentionSource = async (
  organizationId: string,
  repository?: RepositoryRow
): Promise<AttentionSource> => {
  const repositoryFilter = repository ? { repositoryId: repository.id } : {};

  const [repositories, issues, pulls] = await Promise.all([
    repository ? Promise.resolve([repository]) : loadWorkspaceRepositories(organizationId),
    prisma.issue.findMany({
      where: {
        organizationId,
        ...repositoryFilter,
        state: "OPEN",
        deletedAt: null,
        pullRequest: { is: null }
      },
      orderBy: { remoteCreatedAt: "asc" },
      take: ATTENTION_SCAN_LIMIT,
      select: {
        repositoryId: true,
        id: true,
        number: true,
        title: true,
        htmlUrl: true,
        state: true,
        remoteCreatedAt: true,
        remoteUpdatedAt: true,
        assignees: { select: { actor: { select: { login: true } } } },
        labels: { select: { label: { select: { name: true } } } }
      }
    }),
    prisma.pullRequest.findMany({
      where: {
        organizationId,
        ...repositoryFilter,
        state: "OPEN",
        deletedAt: null
      },
      orderBy: { remoteCreatedAt: "asc" },
      take: ATTENTION_SCAN_LIMIT,
      select: {
        repositoryId: true,
        id: true,
        htmlUrl: true,
        state: true,
        draft: true,
        remoteCreatedAt: true,
        issue: {
          select: {
            number: true,
            title: true,
            labels: { select: { label: { select: { name: true } } } }
          }
        }
      }
    })
  ]);

  return { repositories, issues, pulls };
};

const buildAttention = (
  source: AttentionSource,
  now: Date
): { items: AttentionItemDto[]; scan: AttentionScanDto } => {
  const repositories = new Map<string, AttentionRepositoryInput>(
    source.repositories.map((repository) => [
      repository.id,
      {
        id: repository.id,
        name: repository.name,
        fullName: repository.fullName
      }
    ])
  );

  const issues: { repositoryId: string; issue: AttentionIssueInput }[] =
    source.issues.map((issue) => ({
      repositoryId: issue.repositoryId,
      issue: {
        id: issue.id,
        number: issue.number,
        title: issue.title,
        htmlUrl: issue.htmlUrl,
        state: issue.state,
        remoteCreatedAt: issue.remoteCreatedAt,
        remoteUpdatedAt: issue.remoteUpdatedAt,
        assignees: issue.assignees.map((entry) => ({ login: entry.actor.login })),
        labels: issue.labels.map((entry) => ({ name: entry.label.name }))
      }
    }));

  const pulls: { repositoryId: string; pull: AttentionPullInput }[] =
    source.pulls.map((pull) => ({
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
    }));

  return {
    items: computeAttention({ repositories, issues, pulls, now }),
    scan: {
      repositoriesScanned: source.repositories.length,
      issuesScanned: source.issues.length,
      pullsScanned: source.pulls.length,
      truncated:
        source.issues.length >= ATTENTION_SCAN_LIMIT ||
        source.pulls.length >= ATTENTION_SCAN_LIMIT
    }
  };
};

const rules: AttentionRuleDto[] = attentionRules();

export const getRepositoryAttention = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  rawQuery: unknown
): Promise<RepositoryAttentionDto> => {
  const query = parseInput(attentionQuerySchema, rawQuery);
  const repository = await loadRepository(request, organizationId, repositoryId);
  const now = new Date();
  const source = await loadAttentionSource(organizationId, repository);
  const { items, scan } = buildAttention(source, now);
  const returned = items.slice(0, query.limit);

  return {
    repository: {
      id: repository.id,
      name: repository.name,
      fullName: repository.fullName
    },
    generatedAt: now.toISOString(),
    items: returned,
    summary: summarizeAttention(items, returned.length),
    scan,
    rules
  };
};

export const getWorkspaceAttention = async (
  request: Request,
  organizationId: string,
  rawQuery: unknown
): Promise<WorkspaceAttentionDto> => {
  const query = parseInput(attentionQuerySchema, rawQuery);
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const now = new Date();
  const source = await loadAttentionSource(organizationId);
  const { items, scan } = buildAttention(source, now);
  const returned = items.slice(0, query.limit);

  return {
    organizationId,
    generatedAt: now.toISOString(),
    items: returned,
    summary: summarizeAttention(items, returned.length),
    scan,
    rules
  };
};

export const getIntelligenceMetadata = async (
  request: Request,
  organizationId: string
): Promise<IntelligenceMetadataDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  return {
    health: healthMetadata(),
    attention: {
      version: "attention-rules/v1",
      rules,
      ordering: [
        "severity: now before soon before watch",
        "age: older before newer within a severity",
        "kind: issues before pull requests on an exact tie",
        "repository full name, conversation number, then id"
      ]
    }
  };
};


