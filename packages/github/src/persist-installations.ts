import type { Prisma, PrismaClient } from "@backtrack/database";
import { logger } from "@backtrack/logger";

import {
  githubRepoRefSchema
} from "./schemas.js";

/**
 * Installation lifecycle handling.
 *
 * Design decisions (approved for Part 3):
 *  - removing an installation NEVER deletes repositories or domain history;
 *    it deactivates them and marks availability REMOVED;
 *  - reinstalling the same GitHub installation restores the existing rows,
 *    matching repositories by GitHub numeric id, so no duplicates are created;
 *  - the user's prior opt-in (`isActive`) is remembered and restored, but only
 *    for repositories that were active before the removal, so a reinstall does
 *    not silently opt other repositories into analysis.
 */

export type InstallationEventOutcome =
  | { outcome: "processed"; detail: string }
  | { outcome: "ignored"; reason: string };

export interface InstallationEventInput {
  action: string | null;
  payload: unknown;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

const readInstallation = (
  payload: unknown
): { githubInstallationId: bigint; accountLogin: string | null } | null => {
  const record = asRecord(payload);
  const installation = record ? asRecord(record.installation) : null;

  if (!installation || typeof installation.id !== "number") {
    return null;
  }

  const account = asRecord(installation.account);

  return {
    githubInstallationId: BigInt(installation.id),
    accountLogin:
      account && typeof account.login === "string" ? account.login : null
  };
};

/**
 * `installation` event: created, deleted, suspend, unsuspend,
 * new_permissions_accepted.
 */
export const applyInstallationEvent = async (
  client: PrismaClient,
  input: InstallationEventInput
): Promise<InstallationEventOutcome> => {
  const parsed = readInstallation(input.payload);

  if (!parsed) {
    return { outcome: "ignored", reason: "installation payload has no id" };
  }

  const existing = await client.gitHubInstallation.findUnique({
    where: { githubInstallationId: parsed.githubInstallationId },
    select: { id: true, organizationId: true, status: true, deletedAt: true }
  });

  // An installation we never linked (for example created on GitHub before the
  // user finished the Backtrack setup flow) has nothing to update here; the
  // setup callback links it.
  if (!existing) {
    return {
      outcome: "ignored",
      reason: "installation is not linked to a workspace"
    };
  }

  switch (input.action) {
    case "deleted": {
      await client.$transaction(async (tx) => {
        await tx.gitHubInstallation.update({
          where: { id: existing.id },
          data: { status: "DELETED", deletedAt: new Date() }
        });

        // Remember the opt-in BEFORE deactivating, otherwise the subsequent
        // `isActive: false` would erase the only evidence that the user had
        // enabled the repository and a reinstall could not restore it.
        await tx.repository.updateMany({
          where: { installationId: existing.id, isActive: true },
          data: { wasActiveBeforeRemoval: true }
        });

        // Deactivate and mark unavailable, but never delete: history and
        // metrics must survive a removal.
        await tx.repository.updateMany({
          where: { installationId: existing.id, availability: { not: "REMOVED" } },
          data: {
            isActive: false,
            availability: "REMOVED",
            removedAt: new Date()
          }
        });
      });

      logger.info(
        { installationId: existing.id },
        "GitHub installation removed; repositories deactivated without deletion"
      );

      return { outcome: "processed", detail: "installation marked deleted" };
    }

    case "suspend": {
      await client.$transaction(async (tx) => {
        await tx.gitHubInstallation.update({
          where: { id: existing.id },
          data: { status: "SUSPENDED", suspendedAt: new Date() }
        });

        // Suspension is reversible: availability changes, opt-in does not.
        await tx.repository.updateMany({
          where: { installationId: existing.id, availability: "AVAILABLE" },
          data: { availability: "SUSPENDED" }
        });
      });

      return { outcome: "processed", detail: "installation suspended" };
    }

    case "unsuspend":
    case "created":
    case "new_permissions_accepted": {
      await client.$transaction(async (tx) => {
        await tx.gitHubInstallation.update({
          where: { id: existing.id },
          data: {
            status: "ACTIVE",
            suspendedAt: null,
            deletedAt: null,
            reinstatedAt: existing.deletedAt ? new Date() : undefined,
            ...(parsed.accountLogin ? { accountLogin: parsed.accountLogin } : {})
          }
        });

        await restoreInstallationRepositories(tx, existing.id);
      });

      return {
        outcome: "processed",
        detail: `installation ${input.action ?? "updated"}`
      };
    }

    default:
      return {
        outcome: "ignored",
        reason: `unhandled installation action: ${input.action ?? "none"}`
      };
  }
};

/**
 * Restores repositories after an unsuspend/reinstall. Opt-in is restored only
 * for repositories the user had explicitly activated before removal.
 *
 * Exported so the installation-callback path can reuse exactly the same rules:
 * a browser reconnect and a GitHub `installation.created` delivery must never
 * diverge.
 */
export const restoreInstallationRepositories = async (
  client: Prisma.TransactionClient,
  installationId: string
): Promise<void> => {
  await client.repository.updateMany({
    where: { installationId, availability: "REMOVED" },
    data: { availability: "AVAILABLE", removedAt: null }
  });

  await client.repository.updateMany({
    where: { installationId, availability: "SUSPENDED" },
    data: { availability: "AVAILABLE" }
  });

  await client.repository.updateMany({
    where: {
      installationId,
      wasActiveBeforeRemoval: true,
      isActive: false,
      availability: "AVAILABLE"
    },
    data: { isActive: true, wasActiveBeforeRemoval: false }
  });
};

/**
 * `installation_repositories` event: repositories added to or removed from an
 * installation.
 *
 * Added repositories are created/reinstated. Removed repositories are
 * deactivated and marked REMOVED, never deleted, so their history remains
 * queryable and a later re-add restores the same rows.
 */
export const applyInstallationRepositoriesEvent = async (
  client: PrismaClient,
  input: InstallationEventInput
): Promise<InstallationEventOutcome> => {
  const parsed = readInstallation(input.payload);

  if (!parsed) {
    return { outcome: "ignored", reason: "installation payload has no id" };
  }

  const installation = await client.gitHubInstallation.findUnique({
    where: { githubInstallationId: parsed.githubInstallationId },
    select: { id: true, organizationId: true, status: true, deletedAt: true }
  });

  if (!installation) {
    return {
      outcome: "ignored",
      reason: "installation is not linked to a workspace"
    };
  }

  const record = asRecord(input.payload);

  if (input.action === "added") {
    const added = Array.isArray(record?.repositories_added)
      ? record.repositories_added
      : [];

    let upserted = 0;

    for (const candidate of added) {
      const repo = githubRepoRefSchema.safeParse(candidate);

      if (!repo.success) {
        continue;
      }

      await client.$transaction(async (tx) => {
        await upsertRepositoryFromGitHub(tx, {
          organizationId: installation.organizationId,
          installationId: installation.id,
          repository: repo.data
        });
      });

      upserted += 1;
    }

    return { outcome: "processed", detail: `added ${upserted} repositories` };
  }

  if (input.action === "removed") {
    const removed = Array.isArray(record?.repositories_removed)
      ? record.repositories_removed
      : [];

    const ids: bigint[] = [];

    for (const candidate of removed) {
      const repo = githubRepoRefSchema.safeParse(candidate);
      if (repo.success) {
        ids.push(BigInt(repo.data.id));
      }
    }

    if (ids.length > 0) {
      await client.$transaction(async (tx) => {
        await tx.repository.updateMany({
          where: {
            installationId: installation.id,
            githubRepositoryId: { in: ids }
          },
          data: {
            isActive: false,
            availability: "REMOVED",
            removedAt: new Date(),
            wasActiveBeforeRemoval: true
          }
        });
      });
    }

    return {
      outcome: "processed",
      detail: `removed ${ids.length} repositories without deleting history`
    };
  }

  return {
    outcome: "ignored",
    reason: `unhandled installation_repositories action: ${input.action ?? "none"}`
  };
};

export interface UpsertRepositoryInput {
  organizationId: string;
  installationId: string;
  repository: {
    id: number;
    name: string;
    full_name: string;
    owner: { login: string };
    default_branch?: string | null;
    private?: boolean;
    archived?: boolean;
    html_url?: string;
  };
}

/**
 * Creates or reinstates a repository row from a GitHub reference.
 *
 * Uniqueness is `(organizationId, githubRepositoryId)`, so a reinstall updates
 * the existing row (keeping all history) instead of inserting a duplicate.
 */
export const upsertRepositoryFromGitHub = async (
  client: Prisma.TransactionClient,
  input: UpsertRepositoryInput
): Promise<{ id: string }> => {
  const githubRepositoryId = BigInt(input.repository.id);
  const data = {
    name: input.repository.name,
    fullName: input.repository.full_name,
    ownerLogin: input.repository.owner.login,
    defaultBranch: input.repository.default_branch ?? "main",
    isPrivate: input.repository.private ?? false,
    isArchived: input.repository.archived ?? false,
    htmlUrl: input.repository.html_url ?? `https://github.com/${input.repository.full_name}`,
    availability: "AVAILABLE" as const,
    removedAt: null,
    lastSyncedAt: new Date()
  };

  const existing = await client.repository.findUnique({
    where: {
      organizationId_githubRepositoryId: {
        organizationId: input.organizationId,
        githubRepositoryId
      }
    },
    select: { id: true, wasActiveBeforeRemoval: true }
  });

  if (existing) {
    return client.repository.update({
      where: { id: existing.id },
      data: {
        ...data,
        installationId: input.installationId,
        // Restore the previous opt-in only if the user had activated it before.
        ...(existing.wasActiveBeforeRemoval
          ? { isActive: true, wasActiveBeforeRemoval: false }
          : {})
      },
      select: { id: true }
    });
  }

  return client.repository.create({
    data: {
      githubRepositoryId,
      installationId: input.installationId,
      organizationId: input.organizationId,
      ...data
    },
    select: { id: true }
  });
};
