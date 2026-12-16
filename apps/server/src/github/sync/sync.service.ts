import { prisma } from "../../repository-access.js";
import { OUTBOX_EVENT_TYPES } from "@backtrack/github";
import { logger } from "@backtrack/logger";
import type { Request } from "express";
import { z } from "zod";

import { requireGitHubManagement, requireMembership } from "../../auth/workspace.js";
import { ApiError } from "../../errors.js";
import { getAuthContext } from "../../middleware/auth.middleware.js";
import { parseInput } from "../../http/validate.js";

/**
 * Synchronization orchestration for the API.
 *
 * The API never calls GitHub and never touches Redis. Triggering a sync:
 *   1. verifies membership and role;
 *   2. verifies the repository belongs to the workspace;
 *   3. creates a durable `SyncRun` row and an `OutboxEvent` in one transaction;
 *   4. returns immediately.
 *
 * The worker's outbox dispatcher — not this process — submits the queue job, so
 * an API instance can run without a Redis connection at all.
 */

export const OUTBOX_SYNC_EVENT = OUTBOX_EVENT_TYPES.requestSync;

const SYNC_TYPE_TO_EVENT: Record<"INITIAL" | "INCREMENTAL", string> = {
  INITIAL: "initial",
  INCREMENTAL: "incremental"
};

/**
 * Resolves a repository, proving membership and that the repository belongs to
 * the organization in the path. Returns 404 rather than 403 for a repository in
 * another workspace so the endpoint is not an existence oracle.
 */
export interface RepositoryScope {
  id: string;
  organizationId: string;
  fullName: string;
  availability: string;
  installationId: string;
}

export const requireRepositoryScope = async (
  request: Request,
  organizationId: string,
  repositoryId: string
): Promise<RepositoryScope> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, organizationId },
    select: {
      id: true,
      organizationId: true,
      fullName: true,
      availability: true,
      installationId: true
    }
  });

  if (!repository) {
    throw new ApiError(404, "NOT_FOUND", "Repository not found");
  }

  return repository;
};

export const syncRequestSchema = z.object({
  type: z.enum(["initial", "incremental"]).default("incremental")
});

export interface TriggerSyncInput {
  organizationId: string;
  repositoryId: string;
  type: "initial" | "incremental";
}

export interface TriggerSyncResult {
  syncRunId: string;
  status: "PENDING";
  type: "INITIAL" | "INCREMENTAL";
}

/**
 * Creates a sync run and its outbox intent atomically.
 *
 * Note: an already running sync is not blocked. Each run is independent and
 * every write is idempotent, so overlapping runs converge instead of corrupting
 * data; blocking them would risk a stuck run freezing synchronization forever.
 */
export const triggerSync = async (
  request: Request,
  input: TriggerSyncInput
): Promise<TriggerSyncResult> => {
  const context = getAuthContext(request);
  await requireGitHubManagement(context.user.id, input.organizationId);

  const repository = await requireRepositoryScope(
    request,
    input.organizationId,
    input.repositoryId
  );

  if (repository.availability === "REMOVED") {
    throw new ApiError(
      409,
      "CONFLICT",
      "This repository is no longer available through its GitHub installation"
    );
  }

  const type = input.type === "initial" ? "INITIAL" : "INCREMENTAL";

  const result = await prisma.$transaction(async (tx) => {
    const syncRun = await tx.syncRun.create({
      data: {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        type,
        status: "PENDING",
        requestedByUserId: context.user.id
      },
      select: { id: true }
    });

    await tx.outboxEvent.create({
      data: {
        eventType: OUTBOX_SYNC_EVENT,
        dedupeKey: `sync:${syncRun.id}`,
        payload: {
          repositoryId: repository.id,
          syncRunId: syncRun.id,
          syncType: SYNC_TYPE_TO_EVENT[type === "INITIAL" ? "INITIAL" : "INCREMENTAL"]
        },
        status: "PENDING",
        availableAt: new Date()
      },
      select: { id: true }
    });

    return syncRun;
  });

  logger.info(
    {
      organizationId: input.organizationId,
      repositoryId: repository.id,
      syncRunId: result.id,
      type
    },
    "Synchronization requested"
  );

  return { syncRunId: result.id, status: "PENDING", type };
};

export const listSyncRuns = async (
  request: Request,
  organizationId: string,
  repositoryId: string
) => {
  const repository = await requireRepositoryScope(
    request,
    organizationId,
    repositoryId
  );

  const runs = await prisma.syncRun.findMany({
    where: { repositoryId: repository.id, organizationId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      type: true,
      status: true,
      phase: true,
      startedAt: true,
      completedAt: true,
      lastSuccessfulCheckpoint: true,
      issuesSynced: true,
      pullRequestsSynced: true,
      commentsSynced: true,
      reviewsSynced: true,
      reviewCommentsSynced: true,
      commitsSynced: true,
      error: true,
      createdAt: true
    }
  });

  return runs;
};

export const getSyncRun = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  syncRunId: string
) => {
  const repository = await requireRepositoryScope(
    request,
    organizationId,
    repositoryId
  );

  const run = await prisma.syncRun.findFirst({
    where: {
      id: syncRunId,
      repositoryId: repository.id,
      organizationId
    }
  });

  if (!run) {
    throw new ApiError(404, "NOT_FOUND", "Sync run not found");
  }

  return run;
};

export const parseSyncType = (input: unknown): { type: "initial" | "incremental" } =>
  parseInput(syncRequestSchema, input);
