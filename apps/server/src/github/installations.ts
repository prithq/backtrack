import type { Request } from "express";

import { prisma, type Prisma } from "@backtrack/database";
import { restoreInstallationRepositories } from "@backtrack/github";
import { logger } from "@backtrack/logger";

import { ApiError } from "../errors.js";
import { getAuthContext } from "../middleware/auth.middleware.js";
import { requireGitHubManagement, requireMembership } from "../auth/workspace.js";
import {
  buildInstallationUrl,
  fetchInstallationDetails,
  isGitHubAppConfigured,
  isGitHubAppSlugConfigured
} from "./app.js";
import {
  INSTALLATION_STATE_TTL_MS,
  consumeStateToken,
  generateStateToken,
  hashStateToken
} from "./installation-state.js";

const requireGitHubApp = (): void => {
  if (!isGitHubAppConfigured()) {
    throw new ApiError(
      503,
      "GITHUB_UNAVAILABLE",
      "GitHub App is not configured on this server"
    );
  }
};

/**
 * Starts the installation flow. The returned state is a one-time, 10-minute,
 * hashed token bound to (user, organization). The browser never sees the hash.
 */
export const createInstallationStart = async (
  request: Request,
  organizationId: string
): Promise<{ installUrl: string; expiresAt: Date }> => {
  requireGitHubApp();

  if (!isGitHubAppSlugConfigured()) {
    throw new ApiError(
      503,
      "GITHUB_UNAVAILABLE",
      "GITHUB_APP_SLUG is not configured on this server"
    );
  }

  const context = getAuthContext(request);
  await requireGitHubManagement(context.user.id, organizationId);

  const state = generateStateToken();
  const expiresAt = new Date(Date.now() + INSTALLATION_STATE_TTL_MS);

  await prisma.gitHubInstallationState.create({
    data: {
      tokenHash: hashStateToken(state),
      organizationId,
      userId: context.user.id,
      expiresAt
    }
  });

  const installUrl = buildInstallationUrl(state);

  if (!installUrl) {
    throw new ApiError(
      503,
      "GITHUB_UNAVAILABLE",
      "Unable to build the GitHub App installation URL"
    );
  }

  return { installUrl, expiresAt };
};

export interface InstallationCallbackInput {
  state: string;
  installationId: number | null;
  setupAction: string | null;
}

/** Injectable seam for tests; production always verifies with GitHub. */
export interface InstallationCallbackDeps {
  fetchInstallationDetails: typeof fetchInstallationDetails;
}

const DEFAULT_CALLBACK_DEPS: InstallationCallbackDeps = {
  fetchInstallationDetails
};

export interface ConnectedInstallation {
  id: string;
  githubInstallationId: string;
  organizationId: string;
  accountLogin: string;
  accountType: "USER" | "ORGANIZATION";
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  createdAt: Date;
}

/**
 * Completes the GitHub App setup callback.
 *
 * Security model:
 *  - the callback does not require a browser session, because GitHub's redirect
 *    is a top-level navigation that may not carry our cookies;
 *  - the signed state token is the capability. It is looked up by hash, must be
 *    unexpired and unused, and is consumed atomically exactly once;
 *  - the installation is verified through the App API before any write;
 *  - an installation already linked to another organization is rejected.
 */
export const completeInstallationCallback = async (
  input: InstallationCallbackInput,
  deps: InstallationCallbackDeps = DEFAULT_CALLBACK_DEPS
): Promise<ConnectedInstallation> => {
  requireGitHubApp();

  if (input.setupAction === "request") {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "This installation request still needs to be approved by a GitHub organization owner"
    );
  }

  if (input.installationId === null) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Missing installation_id in GitHub callback"
    );
  }

  // Verify with GitHub before touching the database.
  const details = await deps.fetchInstallationDetails(input.installationId);

  if (!details) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      "GitHub installation could not be verified"
    );
  }

  const tokenHash = hashStateToken(input.state);
  const now = new Date();

  // Consume the state in its own transaction *before* linking. This makes the
  // token strictly single-use even if the subsequent link fails: a failed
  // callback forces the user to restart the flow rather than replay the token.
  const consumed = await prisma.$transaction(
    async (tx: Prisma.TransactionClient) => consumeStateToken(tx, tokenHash, now)
  );

  if (!consumed.ok) {
    throw new ApiError(
      consumed.reason === "not_found" ? 404 : 400,
      consumed.reason === "not_found" ? "NOT_FOUND" : "VALIDATION_ERROR",
      consumed.reason === "expired"
        ? "Installation state has expired"
        : consumed.reason === "already_used"
          ? "Installation state has already been used"
          : "Unknown installation state"
    );
  }

  const state = consumed.state;

  const membership = await prisma.member.findFirst({
    where: { userId: state.userId, organizationId: state.organizationId },
    select: { id: true }
  });

  if (!membership) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "The user who started this installation no longer has access to the workspace"
    );
  }

  const linked = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.gitHubInstallation.findUnique({
      where: { githubInstallationId: details.installationId }
    });

    if (existing) {
      if (existing.organizationId !== state.organizationId) {
        // Never reassign an installation across tenants.
        throw new ApiError(
          409,
          "CONFLICT",
          "This GitHub installation is already connected to another workspace"
        );
      }

      // A reconnect may reuse an installation that was removed or suspended.
      // Only then may its repositories be restored: reconnecting an already
      // active installation must not silently re-enable repositories the user
      // deliberately removed from it.
      const wasRemoved =
        existing.status === "DELETED" || existing.deletedAt !== null;

      if (wasRemoved || existing.status === "SUSPENDED") {
        await restoreInstallationRepositories(tx, existing.id);
      }

      return tx.gitHubInstallation.update({
        where: { id: existing.id },
        data: {
          accountLogin: details.accountLogin,
          accountType: details.accountType,
          permissions: details.permissions,
          permissionsUpdatedAt: new Date(),
          status: "ACTIVE",
          suspendedAt: null,
          deletedAt: null,
          reinstatedAt: wasRemoved ? new Date() : undefined
        }
      });
    }

    return tx.gitHubInstallation.create({
      data: {
        githubInstallationId: details.installationId,
        organizationId: state.organizationId,
        accountLogin: details.accountLogin,
        accountType: details.accountType,
        permissions: details.permissions,
        permissionsUpdatedAt: new Date(),
        connectedByUserId: state.userId
      }
    });
  });

  logger.info(
    {
      installationId: details.installationId.toString(),
      organizationId: state.organizationId
    },
    "GitHub installation connected"
  );

  return toConnectedInstallation(linked);
};

const toConnectedInstallation = (installation: {
  id: string;
  githubInstallationId: bigint;
  organizationId: string;
  accountLogin: string;
  accountType: "USER" | "ORGANIZATION";
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  createdAt: Date;
}): ConnectedInstallation => ({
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
  await requireMembership(context.user.id, organizationId);

  const installations = await prisma.gitHubInstallation.findMany({
    where: { organizationId },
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
      data: { status: "DELETED", deletedAt: new Date() }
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
