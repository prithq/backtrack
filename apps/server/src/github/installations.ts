import type { Request } from "express";

import { prisma, Prisma } from "@backtrack/database";
import { restoreInstallationRepositories } from "@backtrack/github";
import { logger } from "@backtrack/logger";

import { ApiError } from "../errors.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import { parseMemberRoles, requireGitHubManagement, requireMembership } from "../auth/workspace.js";
import {
  buildInstallationUrl,
  isGitHubAppConfigured,
  isGitHubAppSlugConfigured
} from "./app.js";
import {
  INSTALLATION_STATE_TTL_MS,
  consumeStateToken,
  generateStateToken,
  hashStateToken
} from "./installation-state.js";

import { authorizationConfig, authorizationUrl, proveAuthority, type githubAuthorityClient } from "./installation-authority.js";

const invalid = () => new ApiError(400, "VALIDATION_ERROR",
  "This installation flow is invalid or expired. Start again from workspace settings.");
const identityRequired = () => new ApiError(403, "FORBIDDEN",
  "Sign in with your linked GitHub account to verify installation ownership.");

async function githubIdentity(userId: string) {
  const accounts = await prisma.account.findMany({
    where: { userId, providerId: "github" }, select: { accountId: true }, take: 2
  });
  if (accounts.length !== 1 || !/^[1-9][0-9]{0,15}$/.test(accounts[0].accountId)) throw identityRequired();
  return BigInt(accounts[0].accountId);
}

async function startLeg(data: {
  organizationId: string; userId: string; sessionHash: string; githubUserId: bigint;
  installationId: bigint | null; expiresAt: Date;
}) {
  const state = generateStateToken();
  const installUrl = data.installationId ? authorizationUrl(state) : buildInstallationUrl(state);
  if (!installUrl) throw invalid();
  await prisma.gitHubInstallationState.create({ data: { ...data, tokenHash: hashStateToken(state) } });
  return { installUrl, expiresAt: data.expiresAt };
}

export async function createInstallationStart(request: Request, organizationId: string, localId?: string) {
  const { user, sessionId } = getAuthContext(request);
  await requireGitHubManagement(user.id, organizationId);
  if (!isGitHubAppConfigured() || !isGitHubAppSlugConfigured()) {
    throw new ApiError(503, "GITHUB_UNAVAILABLE", "GitHub App installation is unavailable.");
  }
  authorizationConfig();
  const existing = localId ? await prisma.gitHubInstallation.findFirst({
    where: { id: localId, organizationId }, select: { githubInstallationId: true }
  }) : null;
  if (localId && !existing) throw invalid();
  return startLeg({
    organizationId, userId: user.id, sessionHash: hashStateToken(sessionId),
    githubUserId: await githubIdentity(user.id),
    installationId: existing?.githubInstallationId ?? null,
    expiresAt: new Date(Date.now() + INSTALLATION_STATE_TTL_MS)
  });
}

async function claim(request: Request, token: string) {
  const { user, sessionId } = getAuthContext(request);
  const result = await prisma.$transaction(tx => consumeStateToken(tx, hashStateToken(token), new Date()));
  if (!result.ok) throw invalid();
  const { userId, organizationId, githubUserId, installationId, expiresAt, sessionHash } = result.state;
  if (user.id !== userId || !githubUserId || sessionHash !== hashStateToken(sessionId)) throw invalid();
  await requireGitHubManagement(userId, organizationId);
  if (await githubIdentity(userId) !== githubUserId) throw identityRequired();
  return { userId, organizationId, githubUserId, installationId, expiresAt, sessionHash };
}

// GitHub's setup redirect supplies a candidate ID only. A fresh state binds
// the subsequent authorization code to that ID and the original deadline.
export async function beginInstallationAuthorization(request: Request, token: string, id: number) {
  const state = await claim(request, token);
  if (state.installationId !== null || !Number.isSafeInteger(id) || id <= 0) throw invalid();
  return startLeg({ ...state, installationId: BigInt(id) });
}

export interface ConnectedInstallation {
  verified: boolean;
  id: string;
  githubInstallationId: string;
  organizationId: string;
  accountLogin: string;
  accountType: "USER" | "ORGANIZATION";
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  createdAt: Date;
}

// Prisma persists session expiry as UTC timestamp(3) without a time zone.
export const sessionIsCurrent = Prisma.sql`s."expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;

export async function completeInstallationCallback(
  request: Request, token: string, code: string, connect?: typeof githubAuthorityClient
): Promise<ConnectedInstallation> {
  const state = await claim(request, token);
  const { installationId, userId, organizationId, githubUserId } = state;
  if (!installationId || !code) throw invalid();
  const before = await prisma.gitHubInstallation.findUnique({
    where: { githubInstallationId: installationId }, select: { updatedAt: true }
  });
  const proof = await proveAuthority(code, token, installationId, githubUserId, connect);
  const { sessionId } = getAuthContext(request);
  try {
    return await prisma.$transaction(async tx => {
      // Serialize against membership revocation, account unlink and logout.
      const roles = await tx.$queryRaw<{ role: string; accountId: string }[]>`
        SELECT m.role, a."accountId" FROM member m JOIN account a ON a."userId" = m."userId"
        JOIN session s ON s."userId" = m."userId"
        WHERE m."organizationId" = ${organizationId} AND m."userId" = ${userId}
        AND a."providerId" = 'github'
        AND s.id = ${sessionId} AND ${sessionIsCurrent} FOR SHARE OF m,a,s`;
      // Check every linked GitHub identity, including links added during OAuth.
      if (roles.length !== 1 || roles[0].accountId !== String(githubUserId) ||
          !parseMemberRoles(roles[0].role).some(r => r === "owner" || r === "admin")) {
        throw new ApiError(403, "FORBIDDEN", "Current workspace management access is required.");
      }
      if (state.expiresAt.getTime() <= Date.now()) throw invalid();
      const data = { ...proof, verifiedAt: new Date(), verifiedByUserId: userId, permissionsUpdatedAt: new Date() };
      if (!before) {
        return toConnectedInstallation(await tx.gitHubInstallation.create({
          data: { ...data, githubInstallationId: installationId, organizationId, connectedByUserId: userId }
        }));
      }
      const existing = await tx.gitHubInstallation.findUnique({ where: { githubInstallationId: installationId } });
      if (!existing || existing.organizationId !== organizationId ||
          (existing.verifiedAccountId !== null && existing.verifiedAccountId !== proof.verifiedAccountId)) {
        throw new ApiError(409, "CONFLICT", "This installation cannot be associated with this workspace.");
      }
      const removed = existing.status === "DELETED" || existing.deletedAt !== null;
      const linked = await tx.gitHubInstallation.update({
        where: { id: existing.id, updatedAt: before.updatedAt },
        data: { ...data, status: "ACTIVE", deletedAt: null, suspendedAt: null,
          reinstatedAt: removed ? new Date() : undefined }
      });
      if (removed || existing.status === "SUSPENDED") await restoreInstallationRepositories(tx, existing.id);
      return toConnectedInstallation(linked);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025"].includes(error.code)) {
      throw new ApiError(409, "CONFLICT", "The installation changed. Start verification again.");
    }
    throw error;
  }
}

const toConnectedInstallation = (installation: {
  verifiedAt: Date | null;
  id: string;
  githubInstallationId: bigint;
  organizationId: string;
  accountLogin: string;
  accountType: "USER" | "ORGANIZATION";
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  createdAt: Date;
}): ConnectedInstallation => ({
  verified: installation.verifiedAt !== null,
  id: installation.id,
  // BigInt is not JSON-serializable; expose the decimal string.
  githubInstallationId: installation.githubInstallationId.toString(),
  organizationId: installation.organizationId,
  accountLogin: installation.accountLogin,
  accountType: installation.accountType,
  status: installation.status,
  createdAt: installation.createdAt
});

/**
 * Lists installations for an organization. Any member may read; only owners
 * and admins may mutate (see the route layer).
 */
export const listInstallations = async (
  request: Request,
  organizationId: string
): Promise<ConnectedInstallation[]> => {
  const context = getAuthContext(request);
  const { roles } = await requireMembership(context.user.id, organizationId);

  const installations = await prisma.gitHubInstallation.findMany({
    where: { organizationId, ...(roles.includes("admin") || roles.includes("owner") ? {} : { verifiedAt: { not: null } }) },
    orderBy: { createdAt: "asc" }
  });

  return installations.map(toConnectedInstallation);
};

/**
 * Disconnects an installation from the workspace.
 *
 * Part 3 change (approved): this is now a soft removal. The installation row is
 * marked DELETED and its repositories are deactivated and marked REMOVED, but
 * nothing is deleted. Deleting would cascade away every repository and all
 * ingested history (issues, pull requests, comments, reviews, commits, metrics),
 * which would be unrecoverable.
 *
 * Consequences:
 *  - repositories stop being synchronized immediately;
 *  - a later reinstall of the same GitHub installation reattaches to these rows
 *    (matching by GitHub numeric id) without creating duplicates;
 *  - each repository's prior opt-in is remembered in `wasActiveBeforeRemoval`.
 *
 * GitHub itself is not modified: that is an action the user performs on GitHub.
 */
export const disconnectInstallation = async (
  request: Request,
  organizationId: string,
  installationId: string
): Promise<void> => {
  const context = getAuthContext(request);
  await requireGitHubManagement(context.user.id, organizationId);

  const installation = await prisma.gitHubInstallation.findFirst({
    where: { id: installationId, organizationId },
    select: { id: true }
  });

  if (!installation) {
    throw new ApiError(404, "NOT_FOUND", "Installation not found");
  }

  await prisma.$transaction(async (tx) => {
    await tx.gitHubInstallation.update({
      where: { id: installation.id },
      data: { status: "DELETED", deletedAt: new Date(), verifiedAt: null }
    });

    // Remember the opt-in before deactivating, so a reinstall can restore
    // exactly the repositories the user had chosen.
    await tx.repository.updateMany({
      where: { installationId: installation.id, isActive: true },
      data: { wasActiveBeforeRemoval: true }
    });

    await tx.repository.updateMany({
      where: { installationId: installation.id, availability: { not: "REMOVED" } },
      data: {
        isActive: false,
        availability: "REMOVED",
        removedAt: new Date()
      }
    });
  });

  logger.info(
    { installationId: installation.id, organizationId },
    "GitHub installation disconnected (soft removal; history preserved)"
  );
};
