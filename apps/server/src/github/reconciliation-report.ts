import { env } from "@backtrack/config";
import { prisma } from "../repository-access.js";
import type { Request } from "express";

import { ApiError } from "../errors.js";
import { requireMembership } from "../auth/workspace.js";
import { getAuthContext } from "../middleware/auth.middleware.js";

/**
 * Read-only reconciliation report.
 *
 * The authoritative repository list still comes from GitHub through
 * `syncInstallationRepositories`. This report does not guess what GitHub would
 * return; it identifies the local conditions that make a reconciliation useful
 * and names the safe action. Nothing is deleted or deactivated here.
 */

const HOUR_MS = 3_600_000;

export interface ReconciliationRepositoryDto {
  id: string;
  name: string;
  fullName: string;
  isActive: boolean;
  availability: string;
  lastSyncedAt: string | null;
  lastSuccessfulSyncAt: string | null;
  metadataStale: boolean;
  initialSyncIncomplete: boolean;
  unavailable: boolean;
}

export interface InstallationReconciliationDto {
  installation: {
    id: string;
    accountLogin: string;
    accountType: string;
    status: string;
    createdAt: string;
  };
  generatedAt: string;
  staleAfterHours: number;
  summary: {
    repositories: number;
    active: number;
    available: number;
    suspended: number;
    removed: number;
    metadataStale: number;
    initialSyncIncomplete: number;
  };
  repositories: ReconciliationRepositoryDto[];
  recommendedAction: "none" | "reconcile" | "sync";
  notes: string[];
}

export const getInstallationReconciliation = async (
  request: Request,
  organizationId: string,
  installationId: string
): Promise<InstallationReconciliationDto> => {
  const context = getAuthContext(request);
  await requireMembership(context.user.id, organizationId);

  const installation = await prisma.gitHubInstallation.findFirst({
    where: { id: installationId, organizationId },
    select: {
      id: true,
      accountLogin: true,
      accountType: true,
      status: true,
      createdAt: true
    }
  });

  if (!installation) {
    throw new ApiError(404, "NOT_FOUND", "Installation not found");
  }

  const repositories = await prisma.repository.findMany({
    where: { organizationId, installationId },
    orderBy: { fullName: "asc" },
    select: {
      id: true,
      name: true,
      fullName: true,
      isActive: true,
      availability: true,
      lastSyncedAt: true,
      lastSuccessfulSyncAt: true
    }
  });

  const completedInitial = await prisma.syncRun.findMany({
    where: {
      organizationId,
      repositoryId: { in: repositories.map((repository) => repository.id) },
      type: "INITIAL",
      status: "COMPLETED"
    },
    select: { repositoryId: true }
  });

  const initialComplete = new Set(
    completedInitial.map((run) => run.repositoryId)
  );

  const now = new Date();
  const staleAfterHours = Math.max(
    2,
    env.GITHUB_RECONCILE_INTERVAL_HOURS * 2
  );
  const staleBefore = new Date(now.getTime() - staleAfterHours * HOUR_MS);

  const rows: ReconciliationRepositoryDto[] = repositories.map((repository) => {
    const metadataStale =
      repository.lastSyncedAt === null ||
      repository.lastSyncedAt.getTime() < staleBefore.getTime();
    const initialSyncIncomplete =
      repository.isActive &&
      repository.lastSuccessfulSyncAt === null &&
      !initialComplete.has(repository.id);

    return {
      id: repository.id,
      name: repository.name,
      fullName: repository.fullName,
      isActive: repository.isActive,
      availability: repository.availability,
      lastSyncedAt: repository.lastSyncedAt?.toISOString() ?? null,
      lastSuccessfulSyncAt: repository.lastSuccessfulSyncAt?.toISOString() ?? null,
      metadataStale,
      initialSyncIncomplete,
      unavailable: repository.availability !== "AVAILABLE"
    };
  });

  const metadataStale = rows.filter((row) => row.metadataStale).length;
  const initialSyncIncomplete = rows.filter(
    (row) => row.initialSyncIncomplete
  ).length;
  const unavailable = rows.filter((row) => row.unavailable).length;

  const recommendedAction: InstallationReconciliationDto["recommendedAction"] =
    rows.length === 0 || metadataStale > 0 || unavailable > 0
      ? "reconcile"
      : initialSyncIncomplete > 0
        ? "sync"
        : "none";

  const notes = [
    "Reconciliation compares the installation's current GitHub access with stored repositories. Missing repositories are marked REMOVED and deactivated, never deleted.",
    "Initial synchronization is a separate action: reconciliation only refreshes repository metadata and availability.",
    "The report is read-only. Use POST /reconcile to apply GitHub metadata reconciliation."
  ];

  if (rows.length === 0) {
    notes.push(
      "No repository metadata is stored for this installation. Reconcile after GitHub finishes the installation."
    );
  }

  return {
    installation: {
      id: installation.id,
      accountLogin: installation.accountLogin,
      accountType: installation.accountType,
      status: installation.status,
      createdAt: installation.createdAt.toISOString()
    },
    generatedAt: now.toISOString(),
    staleAfterHours,
    summary: {
      repositories: rows.length,
      active: rows.filter((row) => row.isActive).length,
      available: rows.filter((row) => row.availability === "AVAILABLE").length,
      suspended: rows.filter((row) => row.availability === "SUSPENDED").length,
      removed: rows.filter((row) => row.availability === "REMOVED").length,
      metadataStale,
      initialSyncIncomplete
    },
    repositories: rows,
    recommendedAction,
    notes
  };
};
