import { prisma } from "@backtrack/database";
import {
  computeAttention,
  type AttentionIssueInput,
  type AttentionPullInput,
  type AttentionRepositoryInput
} from "@backtrack/shared";
import { logger } from "@backtrack/logger";

import { scheduleAttentionTransitionNotification } from "./events.js";
import {
  planAttentionTransitions,
  type StoredAttentionState
} from "./attention.js";

/**
 * Deterministic attention scan.
 *
 * The scan reads the same persisted source rows as the API, uses the same pure
 * engine, and compares the reading with `AttentionNotificationState`. Only real
 * transitions are written to the outbox. The scan is bounded per repository and
 * rotates across repositories using `attentionScannedAt`.
 *
 * A scan transaction writes state and notification events together. If it
 * fails, BullMQ retries the whole repository and the unchanged state produces
 * the same transitions.
 */

const ATTENTION_SCAN_LIMIT = 1_000;
const REPOSITORY_BATCH_SIZE = 25;

type ScanClient = typeof prisma;

interface ScannedRepository {
  id: string;
  organizationId: string;
  name: string;
  fullName: string;
}

const loadAttentionSource = async (
  client: ScanClient,
  repository: ScannedRepository
): Promise<{
  issues: { repositoryId: string; issue: AttentionIssueInput }[];
  pulls: { repositoryId: string; pull: AttentionPullInput }[];
}> => {
  const [issues, pulls] = await Promise.all([
    client.issue.findMany({
      where: {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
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
    client.pullRequest.findMany({
      where: {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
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

  return {
    issues: issues.map((issue) => ({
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
    })),
    pulls: pulls.map((pull) => ({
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
    }))
  };
};

const toStoredState = (row: {
  id: string;
  subjectKind: "ISSUE" | "PULL_REQUEST";
  subjectId: string;
  number: number | null;
  title: string | null;
  htmlUrl: string | null;
  severity: "NOW" | "SOON" | "WATCH";
  reasonCode: string;
  active: boolean;
  lastBecameNowAt: Date | null;
  notifiedAt: Date | null;
  resolvedAt: Date | null;
  firstDetectedAt: Date;
  lastDetectedAt: Date;
}): StoredAttentionState => row;

/**
 * Scans one repository. Exposed so tests and an operator can run a single
 * repository without waiting for the periodic sweep.
 */
export const scanRepositoryAttention = async (
  repositoryId: string,
  client: ScanClient = prisma,
  now = new Date()
): Promise<{ items: number; transitions: number }> => {
  const repository = await client.repository.findUnique({
    where: { installation: { verifiedAt: { not: null } }, id: repositoryId },
    select: {
      id: true,
      organizationId: true,
      name: true,
      fullName: true,
      availability: true,
      isActive: true
    }
  });

  if (!repository) return { items: 0, transitions: 0 };

  if (repository.availability !== "AVAILABLE" || !repository.isActive) {
    await client.repository.updateMany({
      where: { id: repository.id },
      data: { attentionScannedAt: now }
    });
    return { items: 0, transitions: 0 };
  }

  const source = await loadAttentionSource(client, repository);
  const attentionRepository: AttentionRepositoryInput = {
    id: repository.id,
    name: repository.name,
    fullName: repository.fullName
  };

  const items = computeAttention({
    repositories: new Map([[repository.id, attentionRepository]]),
    issues: source.issues,
    pulls: source.pulls,
    now
  });

  const existingRows = await client.attentionNotificationState.findMany({
    where: { repositoryId: repository.id },
    select: {
      id: true,
      subjectKind: true,
      subjectId: true,
      number: true,
      title: true,
      htmlUrl: true,
      severity: true,
      reasonCode: true,
      active: true,
      lastBecameNowAt: true,
      notifiedAt: true,
      resolvedAt: true,
      firstDetectedAt: true,
      lastDetectedAt: true
    }
  });

  const plan = planAttentionTransitions({
    organizationId: repository.organizationId,
    repository: {
      id: repository.id,
      name: repository.name,
      fullName: repository.fullName
    },
    items,
    existing: existingRows.map(toStoredState),
    now
  });

  await client.$transaction(async (tx) => {
    for (const state of plan.upserts) {
      await tx.attentionNotificationState.upsert({
        where: {
          repositoryId_subjectKind_subjectId: {
            repositoryId: repository.id,
            subjectKind: state.subjectKind,
            subjectId: state.subjectId
          }
        },
        create: {
          id: state.id,
          organizationId: repository.organizationId,
          repositoryId: repository.id,
          subjectKind: state.subjectKind,
          subjectId: state.subjectId,
          issueId: state.issueId,
          number: state.number,
          title: state.title,
          htmlUrl: state.htmlUrl,
          severity: state.severity,
          reasonCode: state.reasonCode,
          active: state.active,
          firstDetectedAt: state.firstDetectedAt,
          lastDetectedAt: state.lastDetectedAt,
          lastBecameNowAt: state.lastBecameNowAt,
          notifiedAt: state.notifiedAt,
          resolvedAt: state.resolvedAt
        },
        update: {
          issueId: state.issueId,
          number: state.number,
          title: state.title,
          htmlUrl: state.htmlUrl,
          severity: state.severity,
          reasonCode: state.reasonCode,
          active: state.active,
          lastDetectedAt: state.lastDetectedAt,
          lastBecameNowAt: state.lastBecameNowAt,
          notifiedAt: state.notifiedAt,
          resolvedAt: state.resolvedAt
        }
      });
    }

    for (const event of plan.events) {
      await scheduleAttentionTransitionNotification(tx, event);
    }

    await tx.repository.updateMany({
      where: { id: repository.id },
      data: { attentionScannedAt: now }
    });
  });

  if (plan.events.length > 0) {
    logger.info(
      {
        repositoryId: repository.id,
        items: items.length,
        transitions: plan.events.length
      },
      "Attention transitions scheduled"
    );
  }

  return { items: items.length, transitions: plan.events.length };
};

/** Scans the next bounded, least-recently-scanned batch of repositories. */
export const scanAttentionBatch = async (
  client: ScanClient = prisma,
  options: { repositoryId?: string; now?: Date } = {}
): Promise<{ repositories: number; items: number; transitions: number }> => {
  const now = options.now ?? new Date();

  if (options.repositoryId) {
    const result = await scanRepositoryAttention(options.repositoryId, client, now);
    return { repositories: 1, ...result };
  }

  const repositories = await client.repository.findMany({
    where: { installation: { verifiedAt: { not: null } }, availability: "AVAILABLE", isActive: true },
    // `nulls: "first"` means a never-scanned repository goes before the rest.
    orderBy: { attentionScannedAt: { sort: "asc", nulls: "first" } },
    take: REPOSITORY_BATCH_SIZE,
    select: { id: true }
  });

  let items = 0;
  let transitions = 0;

  for (const repository of repositories) {
    const result = await scanRepositoryAttention(repository.id, client, now);
    items += result.items;
    transitions += result.transitions;
  }

  logger.debug(
    { repositories: repositories.length, items, transitions },
    "Attention scan batch complete"
  );

  return { repositories: repositories.length, items, transitions };
};

export { REPOSITORY_BATCH_SIZE, ATTENTION_SCAN_LIMIT };
