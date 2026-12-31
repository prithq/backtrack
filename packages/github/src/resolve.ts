import { prisma, type Prisma, type PrismaClient } from "@backtrack/database";

import type { NormalizedActor } from "./normalize.js";

/**
 * Shared persistence helpers.
 *
 * Every write is scoped by a database-resolved `(repositoryId, organizationId)`
 * pair. Nothing here trusts an identifier from a webhook payload directly: the
 * caller must first resolve the GitHub ids to a local installation and
 * repository row, which is what pins the tenant.
 */

export type DbClient = PrismaClient | Prisma.TransactionClient;

export interface ResolvedRepository {
  id: string;
  organizationId: string;
  installationId: string;
  githubRepositoryId: bigint;
  githubInstallationId: bigint;
  fullName: string;
  isArchived: boolean;
  availability: "AVAILABLE" | "SUSPENDED" | "REMOVED";
  installationStatus: "ACTIVE" | "SUSPENDED" | "DELETED";
  installationDeletedAt: Date | null;
}

/**
 * Resolves a GitHub installation id to the owning local installation.
 *
 * Returns null when the installation is unknown: a webhook for an installation
 * we never linked is ignored rather than trusted.
 */
export const resolveInstallationByGithubId = async (
  client: DbClient,
  githubInstallationId: bigint
): Promise<{ id: string; organizationId: string; status: string } | null> => {
  const installation = await client.gitHubInstallation.findUnique({
    where: { githubInstallationId, verifiedAt: { not: null } },
    select: { id: true, organizationId: true, status: true }
  });

  return installation;
};

/**
 * Resolves a repository by GitHub ids, proving it belongs to the installation
 * that delivered the event. The `installationId` predicate is what prevents a
 * webhook from one tenant's installation mutating another tenant's repository.
 */
export const resolveRepository = async (
  client: DbClient,
  input: { githubInstallationId: bigint; githubRepositoryId: bigint }
): Promise<ResolvedRepository | null> => {
  const installation = await client.gitHubInstallation.findUnique({
    where: { githubInstallationId: input.githubInstallationId, verifiedAt: { not: null } },
    select: {
      id: true,
      organizationId: true,
      status: true,
      deletedAt: true,
      repositories: {
        where: { githubRepositoryId: input.githubRepositoryId },
        select: {
          id: true,
          organizationId: true,
          installationId: true,
          githubRepositoryId: true,
          fullName: true,
          isArchived: true,
          availability: true
        }
      }
    }
  });

  if (!installation || installation.repositories.length === 0) {
    return null;
  }

  const repository = installation.repositories[0];

  // Defence in depth: the composite foreign key already guarantees this, but a
  // mismatch must never be treated as valid.
  if (repository.organizationId !== installation.organizationId) {
    return null;
  }

  return {
    id: repository.id,
    organizationId: repository.organizationId,
    installationId: repository.installationId,
    githubRepositoryId: repository.githubRepositoryId,
    githubInstallationId: input.githubInstallationId,
    fullName: repository.fullName,
    isArchived: repository.isArchived,
    availability: repository.availability,
    installationStatus: installation.status,
    installationDeletedAt: installation.deletedAt
  };
};

/**
 * Upserts an actor keyed on the stable GitHub numeric id and refreshes the
 * mutable login/avatar. Returns the local id.
 *
 * Duplicate identities cannot occur: `githubId` is unique, so a rename updates
 * the existing row instead of creating a second contributor.
 */
export const upsertActor = async (
  client: DbClient,
  actor: NormalizedActor
): Promise<string> => {
  const row = await client.gitHubActor.upsert({
    where: { githubId: actor.githubId },
    create: {
      githubId: actor.githubId,
      nodeId: actor.nodeId,
      login: actor.login,
      avatarUrl: actor.avatarUrl,
      profileUrl: actor.profileUrl,
      accountType: actor.accountType
    },
    update: {
      nodeId: actor.nodeId,
      login: actor.login,
      avatarUrl: actor.avatarUrl,
      profileUrl: actor.profileUrl,
      accountType: actor.accountType
    },
    select: { id: true }
  });

  return row.id;
};

export const upsertActorOrNull = async (
  client: DbClient,
  actor: NormalizedActor | null
): Promise<string | null> => (actor ? upsertActor(client, actor) : null);

/**
 * Ensures a repository-scoped contributor row exists and records activity.
 *
 * Identity is `(repositoryId, actorId)`, so a repeated event updates the same
 * row. `increment` is used so concurrent webhook processing cannot lose counts.
 */
export interface ContributorActivity {
  issuesOpened?: number;
  pullRequestsOpened?: number;
  reviewsSubmitted?: number;
  commentsCreated?: number;
  commitsAuthored?: number;
}

export const recordContributorActivity = async (
  client: DbClient,
  input: {
    organizationId: string;
    repositoryId: string;
    actorId: string;
    seenAt: Date;
    activity?: ContributorActivity;
  }
): Promise<void> => {
  const activity = input.activity ?? {};

  await client.repositoryContributor.upsert({
    where: {
      repositoryId_actorId: {
        repositoryId: input.repositoryId,
        actorId: input.actorId
      }
    },
    create: {
      organizationId: input.organizationId,
      repositoryId: input.repositoryId,
      actorId: input.actorId,
      firstSeenAt: input.seenAt,
      lastSeenAt: input.seenAt,
      issuesOpened: activity.issuesOpened ?? 0,
      pullRequestsOpened: activity.pullRequestsOpened ?? 0,
      reviewsSubmitted: activity.reviewsSubmitted ?? 0,
      commentsCreated: activity.commentsCreated ?? 0,
      commitsAuthored: activity.commitsAuthored ?? 0
    },
    update: {
      ...(activity.issuesOpened
        ? { issuesOpened: { increment: activity.issuesOpened } }
        : {}),
      ...(activity.pullRequestsOpened
        ? { pullRequestsOpened: { increment: activity.pullRequestsOpened } }
        : {}),
      ...(activity.reviewsSubmitted
        ? { reviewsSubmitted: { increment: activity.reviewsSubmitted } }
        : {}),
      ...(activity.commentsCreated
        ? { commentsCreated: { increment: activity.commentsCreated } }
        : {}),
      ...(activity.commitsAuthored
        ? { commitsAuthored: { increment: activity.commitsAuthored } }
        : {})
    }
  });

  // `lastSeenAt` is monotonic. Prisma cannot express `GREATEST` in an upsert, so
  // the conflict update above leaves the column untouched and this single
  // statement applies the maximum atomically. A late, older delivery can
  // therefore never shrink the contributor's activity window.
  await client.$executeRaw`
    UPDATE "repository_contributor"
    SET "lastSeenAt" = GREATEST("lastSeenAt", ${input.seenAt})
    WHERE "repositoryId" = ${input.repositoryId}
      AND "actorId" = ${input.actorId}
  `;
};

/**
 * True when an incoming payload is older than what we already stored. GitHub
 * does not guarantee delivery order, so an older snapshot must never overwrite
 * newer state.
 */
export const isStaleUpdate = (
  incoming: Date | null,
  existing: Date | null
): boolean => {
  if (!incoming) {
    return false;
  }

  if (!existing) {
    return false;
  }

  return incoming.getTime() < existing.getTime();
};

export const defaultDb = (): PrismaClient => prisma;
