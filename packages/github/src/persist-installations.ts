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
): {
  githubInstallationId: bigint;
  accountLogin: string | null;
  permissions: Record<string, string> | null;
} | null => {
  const record = asRecord(payload);
  const installation = record ? asRecord(record.installation) : null;

  if (!installation || typeof installation.id !== "number") {
    return null;
  }

  const account = asRecord(installation.account);
  const rawPermissions = asRecord(installation.permissions);
  const permissions: Record<string, string> = {};

  if (rawPermissions) {
    for (const [key, value] of Object.entries(rawPermissions)) {
      if (typeof value === "string") permissions[key] = value;
    }
  }

  return {
    githubInstallationId: BigInt(installation.id),
    accountLogin:
      account && typeof account.login === "string" ? account.login : null,
    permissions:
      rawPermissions && Object.keys(permissions).length > 0 ? permissions : null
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

  const accountLoginData = parsed.accountLogin
    ? { accountLogin: parsed.accountLogin }
    : {};
  const permissionData = parsed.permissions
    ? {
        permissions: parsed.permissions,
        permissionsUpdatedAt: new Date()
      }
    : {};
  const metadataData = { ...accountLoginData, ...permissionData };

  switch (input.action) {
    case "deleted": {
      // DELETED is terminal for webhook-driven transitions. A redelivered
      // delete is a no-op rather than a new removal timestamp.
      if (existing.status === "DELETED") {
        return {
          outcome: "ignored",
          reason: "installation is already deleted"
        };
      }

      const transitioned = await client.$transaction(async (tx) => {
        // Conditional transition: if another worker already deleted it, this
        // update matches nothing and only the winner deactivates repositories.
        const updated = await tx.gitHubInstallation.updateMany({
          where: { id: existing.id, status: { not: "DELETED" } },
          data: { status: "DELETED", deletedAt: new Date() }
        });

        if (updated.count !== 1) {
          return false;
        }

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

        return true;
      });

      if (!transitioned) {
        return {
          outcome: "ignored",
          reason: "installation was already deleted by a concurrent event"
        };
      }

      logger.info(
        { installationId: existing.id },
        "GitHub installation removed; repositories deactivated without deletion"
      );

      return { outcome: "processed", detail: "installation marked deleted" };
    }

    case "suspend": {
      // A late suspend must not move a terminal installation backwards.
      if (existing.status === "DELETED") {
        return {
          outcome: "ignored",
          reason: "installation is deleted; stale suspend ignored"
        };
      }

      const transitioned = await client.$transaction(async (tx) => {
        const updated = await tx.gitHubInstallation.updateMany({
          where: {
            id: existing.id,
            status: { in: ["ACTIVE", "SUSPENDED"] },
            deletedAt: null
          },
          data: { status: "SUSPENDED", suspendedAt: new Date() }
        });

        if (updated.count !== 1) {
          return false;
        }

        // Suspension is reversible: availability changes, opt-in does not.
        await tx.repository.updateMany({
          where: { installationId: existing.id, availability: "AVAILABLE" },
          data: { availability: "SUSPENDED" }
        });

        return true;
      });

      if (!transitioned) {
        return {
          outcome: "ignored",
          reason: "installation cannot be suspended from its current state"
        };
      }

      return { outcome: "processed", detail: "installation suspended" };
    }

    case "unsuspend": {
      // Unsuspend is only valid for a currently SUSPENDED installation. It is
      // not a reinstall: a delayed unsuspend must never resurrect a DELETED
      // installation, and an unsuspend for an already ACTIVE installation must
      // not restore repositories the user removed individually.
      if (existing.status === "DELETED" || existing.deletedAt !== null) {
        return {
          outcome: "ignored",
          reason: "installation is deleted; stale unsuspend ignored"
        };
      }

      const restored = await client.$transaction(async (tx) => {
        const updated = await tx.gitHubInstallation.updateMany({
          where: {
            id: existing.id,
            status: "SUSPENDED",
            deletedAt: null
          },
          data: {
            status: "ACTIVE",
            suspendedAt: null,
            ...metadataData
          }
        });

        if (updated.count !== 1) {
          return false;
        }

        await restoreInstallationRepositories(tx, existing.id);
        return true;
      });

      if (!restored) {
        return {
          outcome: "ignored",
          reason: "installation is not suspended; stale unsuspend ignored"
        };
      }

      return { outcome: "processed", detail: "installation unsuspended" };
    }

    case "created": {
      // `installation.created` is the explicit reinstall signal. It may restore
      // a DELETED installation, unlike unsuspend. A duplicate `created` for an
      // already ACTIVE installation only refreshes metadata.
      const wasRemoved =
        existing.status === "DELETED" || existing.deletedAt !== null;
      const wasSuspended = existing.status === "SUSPENDED";

      if (wasRemoved) {
        const restored = await client.$transaction(async (tx) => {
          const updated = await tx.gitHubInstallation.updateMany({
            where: {
              id: existing.id,
              OR: [{ status: "DELETED" }, { deletedAt: { not: null } }]
            },
            data: {
              status: "ACTIVE",
              suspendedAt: null,
              deletedAt: null,
              reinstatedAt: new Date(),
              ...metadataData
            }
          });

          if (updated.count !== 1) {
            return false;
          }

          await restoreInstallationRepositories(tx, existing.id);
          return true;
        });

        if (!restored) {
          return {
            outcome: "ignored",
            reason: "installation was already restored by a concurrent event"
          };
        }

        return { outcome: "processed", detail: "installation reinstalled" };
      }

      if (wasSuspended) {
        const restored = await client.$transaction(async (tx) => {
          const updated = await tx.gitHubInstallation.updateMany({
            where: {
              id: existing.id,
              status: "SUSPENDED",
              deletedAt: null
            },
            data: {
              status: "ACTIVE",
              suspendedAt: null,
              ...metadataData
            }
          });

          if (updated.count !== 1) {
            return false;
          }

          await restoreInstallationRepositories(tx, existing.id);
          return true;
        });

        if (!restored) {
          return {
            outcome: "ignored",
            reason: "installation state changed concurrently"
          };
        }

        return {
          outcome: "processed",
          detail: "installation reactivated"
        };
      }

      await client.gitHubInstallation.updateMany({
        where: { id: existing.id, status: "ACTIVE" },
        data: metadataData
      });

      return {
        outcome: "processed",
        detail: "installation metadata refreshed"
      };
    }

    case "new_permissions_accepted": {
      // Permission acceptance is not a lifecycle transition. Never use it to
      // revive a deleted or suspended installation.
      if (existing.status === "DELETED") {
        return {
          outcome: "ignored",
          reason: "installation is deleted"
        };
      }

      await client.gitHubInstallation.updateMany({
        where: { id: existing.id, status: { not: "DELETED" } },
        data: metadataData
      });

      return {
        outcome: "processed",
        detail: "installation permissions refreshed"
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
