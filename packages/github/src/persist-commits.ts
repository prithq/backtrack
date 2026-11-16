import type { DbClient } from "./resolve.js";
import { recordContributorActivity, upsertActorOrNull } from "./resolve.js";
import type { NormalizedActor, NormalizedCommit } from "./normalize.js";

/**
 * Commit metadata persistence.
 *
 * Only commit identity and metadata are stored: sha, message, timestamps and
 * actor links. No diffs, patches or source files.
 */

export interface UpsertCommitInput {
  organizationId: string;
  repositoryId: string;
  commit: NormalizedCommit;
  branch: string | null;
}

export const upsertCommit = async (
  client: DbClient,
  input: UpsertCommitInput
): Promise<string> => {
  const { organizationId, repositoryId, commit, branch } = input;

  const authorId = await upsertActorOrNull(client, commit.author);
  const committerId = await upsertActorOrNull(client, commit.committer);

  const existing = await client.repositoryCommit.findUnique({
    where: {
      repositoryId_sha: { repositoryId, sha: commit.sha }
    },
    select: { id: true, authorId: true }
  });

  const row = await client.repositoryCommit.upsert({
    where: {
      repositoryId_sha: { repositoryId, sha: commit.sha }
    },
    create: {
      organizationId,
      repositoryId,
      sha: commit.sha,
      message: commit.message,
      authorId,
      committerId,
      authoredAt: commit.authoredAt,
      committedAt: commit.committedAt,
      htmlUrl: commit.htmlUrl,
      branch
    },
    update: {
      message: commit.message,
      authorId,
      committerId,
      authoredAt: commit.authoredAt,
      committedAt: commit.committedAt,
      htmlUrl: commit.htmlUrl
    },
    select: { id: true }
  });

  // Commit identity comes from the API's `author` user, which is null for
  // commits pushed by an unlinked email. Only count when a real actor exists and
  // the commit is new, so replays do not inflate contribution counts.
  const activityActorId = authorId ?? committerId;
  if (!existing && activityActorId) {
    await recordContributorActivity(client, {
      organizationId,
      repositoryId,
      actorId: activityActorId,
      seenAt: commit.committedAt,
      activity: { commitsAuthored: 1 }
    });
  }

  return row.id;
};

/**
 * Records a contributor relationship without incrementing a counter, used for
 * actors that appear in a payload but did not author the primary resource
 * (e.g. a pusher or a review requester).
 */
export const touchContributor = async (
  client: DbClient,
  input: {
    organizationId: string;
    repositoryId: string;
    actor: NormalizedActor | null;
    seenAt: Date;
  }
): Promise<void> => {
  if (!input.actor) {
    return;
  }

  const actorId = await upsertActorOrNull(client, input.actor);
  if (!actorId) {
    return;
  }

  await recordContributorActivity(client, {
    organizationId: input.organizationId,
    repositoryId: input.repositoryId,
    actorId,
    seenAt: input.seenAt
  });
};

export interface UpsertPushCommitInput {
  organizationId: string;
  repositoryId: string;
  commit: {
    sha: string;
    message: string;
    htmlUrl: string;
    authoredAt: Date | null;
    committedAt: Date;
    authorLogin: string | null;
  };
  branch: string | null;
}

/**
 * Stores a commit from a push payload.
 *
 * The push payload only carries a git identity, so there is no numeric GitHub
 * id to key an actor on. The row is stored without an author link, and
 * reconciliation subsequently resolves the commit through the REST API and
 * attaches the real actor. Ingestion never fabricates an actor from a name or an
 * email address, and never stores the email.
 */
export const upsertPushCommit = async (
  client: DbClient,
  input: UpsertPushCommitInput
): Promise<string> => {
  const { organizationId, repositoryId, commit, branch } = input;

  // If reconciliation already enriched this commit, keep the actor links and
  // only refresh the branch context.
  const existing = await client.repositoryCommit.findUnique({
    where: { repositoryId_sha: { repositoryId, sha: commit.sha } },
    select: { id: true, authorId: true, branch: true }
  });

  if (existing) {
    await client.repositoryCommit.update({
      where: { id: existing.id },
      data: {
        message: commit.message,
        branch: branch ?? existing.branch
      }
    });

    return existing.id;
  }

  const row = await client.repositoryCommit.create({
    data: {
      organizationId,
      repositoryId,
      sha: commit.sha,
      message: commit.message,
      authoredAt: commit.authoredAt,
      committedAt: commit.committedAt,
      htmlUrl: commit.htmlUrl,
      branch
    },
    select: { id: true }
  });

  return row.id;
};
