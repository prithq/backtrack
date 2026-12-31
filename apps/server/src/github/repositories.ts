import type { Request } from "express";

import { prisma } from "../repository-access.js";
import { prisma as database, type Prisma, type PrismaClient } from "@backtrack/database";
import { logger } from "@backtrack/logger";

import { ApiError } from "../errors.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import { requireGitHubManagement, requireMembership } from "../auth/workspace.js";
import {
  fetchInstallationDetails,
  isGitHubAppConfigured,
  listInstallationRepositories,
  type NormalizedRepository
} from "./app.js";

// Keep internal gate settings and worker checkpoints outside the public response.
const repositoryMetadata = {
  id: true,
  githubRepositoryId: true,
  installationId: true,
  organizationId: true,
  name: true,
  fullName: true,
  ownerLogin: true,
  defaultBranch: true,
  isPrivate: true,
  isArchived: true,
  htmlUrl: true,
  isActive: true,
  availability: true,
  availableAt: true,
  removedAt: true,
  wasActiveBeforeRemoval: true,
  lastSyncedAt: true,
  lastSuccessfulSyncAt: true,
  syncCheckpointAt: true,
  reconcileAttemptedAt: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.RepositorySelect;

type RepositoryRow = Prisma.RepositoryGetPayload<{ select: typeof repositoryMetadata }>;

export type SerializedRepository = Omit<RepositoryRow, "githubRepositoryId"> & {
  githubRepositoryId: string;
};

const serializeRepository = (row: RepositoryRow): SerializedRepository => ({
  ...row,
  githubRepositoryId: row.githubRepositoryId.toString()
});

export const listRepositories = async (
  request: Request,
  organizationId: string
): Promise<SerializedRepository[]> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const repositories = await prisma.repository.findMany({
    where: { organizationId },
    orderBy: { fullName: "asc" },
    select: repositoryMetadata
  });

  return repositories.map(serializeRepository);
};

export const getRepository = async (
  request: Request,
  organizationId: string,
  repositoryId: string
): Promise<SerializedRepository> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, organizationId },
    select: repositoryMetadata
  });

  if (!repository) {
    throw new ApiError(404, "NOT_FOUND", "Repository not found");
  }

  return serializeRepository(repository);
};

export interface SyncResult {
  added: number;
  updated: number;
  deactivated: number;
  total: number;
}

export interface ReconcileInput {
  organizationId: string;
  installationId: string;
  repositories: NormalizedRepository[];
  syncedAt: Date;
}

/**
 * Pure persistence/reconciliation step. Kept separate from the GitHub API call
 * so it can be exercised without network access, and so a GitHub failure can
 * never run half of it: the caller only invokes this after a successful fetch.
 */
export const reconcileRepositories = async (
  client: PrismaClient,
  input: ReconcileInput
): Promise<SyncResult> => {
  const { organizationId, installationId, repositories, syncedAt } = input;

  return client.$transaction(async (tx) => {
    const installation = await tx.gitHubInstallation.findFirst({
      where: { id: installationId, organizationId, verifiedAt: { not: null }, status: "ACTIVE", deletedAt: null }
    });
    if (!installation) throw new ApiError(403, "FORBIDDEN", "Installation verification required.");
    let added = 0;
    let updated = 0;

    for (const repository of repositories) {
      const existing = await tx.repository.findUnique({
        where: {
          organizationId_githubRepositoryId: {
            organizationId,
            githubRepositoryId: repository.githubRepositoryId
          }
        },
        select: { id: true, installationId: true }
      });

      if (existing && existing.installationId !== installationId) {
        throw new ApiError(409, "CONFLICT", "Repository association requires review.");
      }
      await tx.repository.upsert({
        // Never move history to a different installation on a numeric ID match.
        where: {
          organizationId_githubRepositoryId: {
            organizationId,
            githubRepositoryId: repository.githubRepositoryId
          }
        },
        create: {
          githubRepositoryId: repository.githubRepositoryId,
          installationId,
          organizationId,
          name: repository.name,
          fullName: repository.fullName,
          ownerLogin: repository.ownerLogin,
          defaultBranch: repository.defaultBranch,
          isPrivate: repository.isPrivate,
          isArchived: repository.isArchived,
          htmlUrl: repository.htmlUrl,
          lastSyncedAt: syncedAt
        },
        update: {
          name: repository.name,
          fullName: repository.fullName,
          ownerLogin: repository.ownerLogin,
          defaultBranch: repository.defaultBranch,
          isPrivate: repository.isPrivate,
          isArchived: repository.isArchived,
          htmlUrl: repository.htmlUrl,
          lastSyncedAt: syncedAt,
          // A repository that reappears becomes available again without
          // silently re-enabling analysis.
          availability: "AVAILABLE",
          removedAt: null
        }
      });

      if (existing) {
        updated += 1;
      } else {
        added += 1;
      }
    }

    // Anything previously synced from this installation but absent now is
    // inaccessible. Part 3: mark it unavailable as well as inactive, remembering
    // the opt-in so a later re-grant restores the user's choice. Nothing is
    // ever deleted.
    const remoteIds = repositories.map((repository) => repository.githubRepositoryId);
    const deactivated = await tx.repository.updateMany({
      where: {
        organizationId,
        installationId,
        githubRepositoryId: { notIn: remoteIds }
      },
      data: {
        isActive: false,
        lastSyncedAt: syncedAt,
        availability: "REMOVED",
        removedAt: syncedAt,
        wasActiveBeforeRemoval: true
      }
    });

    return {
      added,
      updated,
      deactivated: deactivated.count,
      total: repositories.length
    };
  });
};

/**
 * Pulls every repository the installation can reach and reconciles the local
 * records. All writes happen in one transaction *after* GitHub responds
 * successfully, so an API failure cannot leave partial data behind.
 *
 * Repositories that disappear from GitHub are marked inactive and unsynced
 * rather than deleted, preserving any Part 3 history attached to them.
 */
export const syncInstallationRepositories = async (
  request: Request,
  organizationId: string,
  installationId: string
): Promise<SyncResult> => {
  if (!isGitHubAppConfigured()) {
    throw new ApiError(
      503,
      "GITHUB_UNAVAILABLE",
      "GitHub App is not configured on this server"
    );
  }

  const context = getAuthContext(request);
  await requireGitHubManagement(context.user.id, organizationId);

  const installation = await prisma.gitHubInstallation.findFirst({
    where: { id: installationId, organizationId, status: "ACTIVE", deletedAt: null }
  });

  if (!installation) {
    throw new ApiError(404, "NOT_FOUND", "Installation not found");
  }

  // Re-verify with GitHub: the installation may have been revoked.
  const details = await fetchInstallationDetails(
    Number(installation.githubInstallationId)
  );

  if (!details) {
    await prisma.gitHubInstallation.updateMany({
      where: { id: installation.id, verifiedAt: installation.verifiedAt },
      data: { status: "DELETED", verifiedAt: null }
    });

    throw new ApiError(
      409,
      "CONFLICT",
      "The GitHub installation is no longer accessible; reconnect it"
    );
  }

  let remoteRepositories;
  try {
    remoteRepositories = await listInstallationRepositories(
      Number(installation.githubInstallationId)
    );
  } catch {
    logger.error(
      { installationId: installation.id },
      "GitHub repository listing failed"
    );
    throw new ApiError(
      502,
      "GITHUB_ERROR",
      "Unable to list repositories from GitHub"
    );
  }

  return reconcileRepositories(database, {
    organizationId,
    installationId: installation.id,
    repositories: remoteRepositories,
    syncedAt: new Date()
  });
};

/**
 * Explicit activation toggle. Repositories are inactive by default, so nothing
 * enters maintenance analysis merely because the App can read it.
 */
export const setRepositoryActive = async (
  request: Request,
  organizationId: string,
  repositoryId: string,
  isActive: boolean
): Promise<SerializedRepository> => {
  const context = getAuthContext(request);
  await requireGitHubManagement(context.user.id, organizationId);

  const repository = await prisma.repository.findFirst({
    where: { id: repositoryId, organizationId },
    select: { id: true }
  });

  if (!repository) {
    throw new ApiError(404, "NOT_FOUND", "Repository not found");
  }

  const updated = await prisma.repository.update({
    where: { id: repository.id },
    data: { isActive },
    select: repositoryMetadata
  });

  return serializeRepository(updated);
};
