import type { PrismaClient } from "@backtrack/database";
import { logger } from "@backtrack/logger";

import {
  githubIssueCommentSchema,
  githubIssueSchema,
  githubLabelSchema,
  githubMilestoneSchema,
  githubPullRequestSchema,
  githubPushCommitSchema,
  githubReviewCommentSchema,
  githubReviewSchema,
  githubUserSchema,
  webhookEnvelopeSchema
} from "./schemas.js";
import {
  normalizeIssue,
  normalizeIssueComment,
  normalizePullRequest,
  normalizePushCommit,
  normalizeReview,
  normalizeReviewComment
} from "./normalize.js";
import {
  tombstoneIssue,
  tombstoneLabel,
  tombstoneMilestone,
  upsertIssue,
  upsertLabel,
  upsertPullRequest
} from "./persist-issues.js";
import {
  tombstoneIssueComment,
  tombstoneReviewComment,
  upsertIssueComment,
  upsertPullRequestReview,
  upsertReviewComment
} from "./persist-comments.js";
import { touchContributor, upsertPushCommit } from "./persist-commits.js";
import {
  applyInstallationEvent,
  applyInstallationRepositoriesEvent
} from "./persist-installations.js";
import {
  resolveRepository,
  type DbClient,
  type ResolvedRepository
} from "./resolve.js";

/**
 * Webhook event application.
 *
 * Every handler is:
 *  - idempotent (upserts keyed on GitHub numeric ids),
 *  - out-of-order safe (remote timestamps guard writes),
 *  - tombstoning rather than destructive (history is never deleted),
 *  - tenant-pinned (the repository is resolved from installation + GitHub ids,
 *    never from the payload alone).
 *
 * Payload shapes follow GitHub's actual webhook envelopes, where the resource
 * is nested (`payload.issue`, `payload.comment`, `payload.pull_request`,
 * `payload.review`, `payload.label`, `payload.milestone`), not at the root.
 */

export type ApplyOutcome =
  | { outcome: "processed"; detail?: string }
  | { outcome: "ignored"; reason: string }
  | { outcome: "unsupported"; reason: string };

/** Permanent failure: retrying the same payload cannot succeed. */
export class PermanentProcessingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentProcessingError";
  }
}

/** The delivery cannot be applied because it does not concern linked data. */
export class IgnorableDelivery extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "IgnorableDelivery";
    this.reason = reason;
  }
}

export interface DeliveryContext {
  eventName: string;
  action: string | null;
  payload: unknown;
  client: PrismaClient;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;

/**
 * Extracts the installation and repository ids from an envelope. GitHub omits
 * `installation` on some legacy deliveries, in which case the repository is
 * resolved through its numeric id alone (still tenant-pinned, because the
 * repository row itself carries the organization).
 */
const extractIds = (
  payload: unknown
): { githubInstallationId: bigint | null; githubRepositoryId: bigint | null } => {
  const record = asRecord(payload);
  const installation = record ? asRecord(record.installation) : null;
  const repository = record ? asRecord(record.repository) : null;

  return {
    githubInstallationId:
      installation && typeof installation.id === "number"
        ? BigInt(installation.id)
        : null,
    githubRepositoryId:
      repository && typeof repository.id === "number"
        ? BigInt(repository.id)
        : null
  };
};

/**
 * Resolves the repository a delivery may touch, or throws `IgnorableDelivery`.
 * The installation id is preferred; the repository id alone is enough because
 * `resolveRepository` still verifies the tenant link.
 */
const requireRepository = async (
  client: DbClient,
  payload: unknown
): Promise<ResolvedRepository> => {
  const ids = extractIds(payload);

  if (ids.githubRepositoryId === null) {
    throw new IgnorableDelivery("payload has no repository");
  }

  const repository = ids.githubInstallationId
    ? await resolveRepository(client, {
        githubInstallationId: ids.githubInstallationId,
        githubRepositoryId: ids.githubRepositoryId
      })
    : await resolveRepositoryByRepoId(client, ids.githubRepositoryId);

  if (!repository) {
    throw new IgnorableDelivery("repository installation is not linked or verified");
  }

  if (repository.installationDeletedAt !== null) {
    throw new IgnorableDelivery("installation was removed");
  }

  // Lifecycle guard: a delivery that arrived after the installation was
  // suspended/deleted, after the repository was removed, or after it was
  // archived must not mutate stored domain data. GitHub may redeliver an old
  // event long after the state changed; retrying cannot make it valid.
  if (repository.installationStatus !== "ACTIVE") {
    throw new IgnorableDelivery("installation is not active");
  }

  if (repository.availability !== "AVAILABLE") {
    throw new IgnorableDelivery("repository is not available");
  }

  if (repository.isArchived) {
    throw new IgnorableDelivery("repository is archived");
  }

  return repository;
};

/**
 * Fallback resolution for deliveries without an installation object. Uses the
 * composite uniqueness of `(organizationId, githubRepositoryId)` to find the
 * owning row, then verifies the installation is still linked.
 */
const resolveRepositoryByRepoId = async (
  client: DbClient,
  githubRepositoryId: bigint
): Promise<ResolvedRepository | null> => {
  const rows = await client.repository.findMany({
    where: { githubRepositoryId },
    select: {
      id: true,
      organizationId: true,
      installationId: true,
      githubRepositoryId: true,
      fullName: true,
      isArchived: true,
      availability: true,
      installation: {
        select: {
          githubInstallationId: true,
          verifiedAt: true,
          status: true,
          deletedAt: true
        }
      }
    },
    take: 2
  });

  // Ambiguous (same GitHub repository linked to two workspaces through
  // different installations): refuse rather than guess a tenant.
  if (rows.length !== 1 || !rows[0].installation.verifiedAt) {
    return null;
  }

  const row = rows[0];

  return {
    id: row.id,
    organizationId: row.organizationId,
    installationId: row.installationId,
    githubRepositoryId: row.githubRepositoryId,
    githubInstallationId: row.installation.githubInstallationId,
    fullName: row.fullName,
    isArchived: row.isArchived,
    availability: row.availability,
    installationStatus: row.installation.status,
    installationDeletedAt: row.installation.deletedAt
  };
};

/** Parses a nested resource, failing permanently when it is unusable. */
const parseNested = <T>(
  schema: { safeParse: (input: unknown) => { success: boolean; data?: T } },
  payload: unknown,
  key: string
): T => {
  const record = asRecord(payload);
  const nested = record ? record[key] : undefined;
  const result = schema.safeParse(nested);

  if (!result.success || result.data === undefined) {
    throw new PermanentProcessingError(`payload.${key} did not validate`);
  }

  return result.data;
};

/** `issues`: opened, edited, closed, reopened, assigned, labeled, … */
const applyIssuesEvent = async (
  client: PrismaClient,
  action: string | null,
  payload: unknown
): Promise<ApplyOutcome> => {
  webhookEnvelopeSchema.parse(payload);

  const repository = await requireRepository(client, payload);
  const issue = normalizeIssue(
    parseNested(githubIssueSchema, payload, "issue")
  );

  if (action === "deleted") {
    await client.$transaction(async (tx) => {
      await tombstoneIssue(tx, {
        repositoryId: repository.id,
        number: issue.number,
        deletedAt: new Date()
      });
    });

    return { outcome: "processed", detail: "issue tombstoned" };
  }

  await client.$transaction(async (tx) => {
    await upsertIssue(tx, {
      organizationId: repository.organizationId,
      repositoryId: repository.id,
      issue
    });
  });

  return {
    outcome: "processed",
    detail: issue.isPullRequest
      ? "pull-request-backed issue updated"
      : `issue ${action ?? "updated"}`
  };
};

/** `issue_comment`: created, edited, deleted. */
const applyIssueCommentEvent = async (
  client: PrismaClient,
  action: string | null,
  payload: unknown
): Promise<ApplyOutcome> => {
  webhookEnvelopeSchema.parse(payload);

  const repository = await requireRepository(client, payload);
  const issue = normalizeIssue(
    parseNested(githubIssueSchema, payload, "issue")
  );
  const comment = normalizeIssueComment(
    parseNested(githubIssueCommentSchema, payload, "comment")
  );

  if (action === "deleted") {
    await client.$transaction(async (tx) => {
      await tombstoneIssueComment(tx, {
        repositoryId: repository.id,
        githubCommentId: comment.githubCommentId,
        deletedAt: new Date()
      });
    });

    return { outcome: "processed", detail: "comment tombstoned" };
  }

  await client.$transaction(async (tx) => {
    const { issueId } = await upsertIssue(tx, {
      organizationId: repository.organizationId,
      repositoryId: repository.id,
      issue
    });

    await upsertIssueComment(tx, {
      organizationId: repository.organizationId,
      repositoryId: repository.id,
      issueId,
      comment
    });
  });

  return { outcome: "processed", detail: "issue comment upserted" };
};

/**
 * Shared PR + issue projection. A `pull_request` object lacks `state_reason`
 * but otherwise satisfies the issue schema for every field we persist.
 */
const upsertPullRequestFromPayload = async (
  client: DbClient,
  repository: ResolvedRepository,
  payload: unknown
): Promise<{ pullRequestId: string; issueId: string }> => {
  const pr = parseNested(githubPullRequestSchema, payload, "pull_request");

  const issueParsed = githubIssueSchema.safeParse(pr);

  if (!issueParsed.success) {
    throw new PermanentProcessingError(
      "pull_request payload cannot be normalized as an issue"
    );
  }

  return upsertPullRequest(client, {
    organizationId: repository.organizationId,
    repositoryId: repository.id,
    issue: normalizeIssue(issueParsed.data),
    pullRequest: normalizePullRequest(pr)
  });
};

/** `pull_request`: lifecycle actions and review-request metadata. */
const applyPullRequestEvent = async (
  client: PrismaClient,
  action: string | null,
  payload: unknown
): Promise<ApplyOutcome> => {
  webhookEnvelopeSchema.parse(payload);

  const repository = await requireRepository(client, payload);

  if (action === "deleted") {
    const pr = parseNested(githubPullRequestSchema, payload, "pull_request");

    await client.$transaction(async (tx) => {
      await tombstoneIssue(tx, {
        repositoryId: repository.id,
        number: pr.number,
        deletedAt: new Date()
      });
      await tx.pullRequest.updateMany({
        where: {
          repositoryId: repository.id,
          githubPullRequestId: BigInt(pr.id)
        },
        data: { deletedAt: new Date() }
      });
    });

    return { outcome: "processed", detail: "pull request tombstoned" };
  }

  await client.$transaction(async (tx) => {
    await upsertPullRequestFromPayload(tx, repository, payload);
  });

  // A newly requested reviewer is recorded as a contributor even before they
  // review; this is metadata only, no notification is generated.
  if (action === "review_requested") {
    const requested = asRecord(asRecord(payload)?.requested_reviewer);
    const parsed = githubUserSchema.safeParse(requested);

    if (parsed.success) {
      await client.$transaction(async (tx) => {
        await touchContributor(tx, {
          organizationId: repository.organizationId,
          repositoryId: repository.id,
          actor: {
            githubId: BigInt(parsed.data.id),
            nodeId: parsed.data.node_id ?? null,
            login: parsed.data.login,
            avatarUrl: parsed.data.avatar_url ?? null,
            profileUrl: parsed.data.html_url ?? null,
            accountType: parsed.data.type === "Bot" ? "BOT" : "USER"
          },
          seenAt: new Date()
        });
      });
    }
  }

  return { outcome: "processed", detail: `pull request ${action ?? "updated"}` };
};

/** `pull_request_review`: submitted, dismissed, edited. */
const applyReviewEvent = async (
  client: PrismaClient,
  action: string | null,
  payload: unknown
): Promise<ApplyOutcome> => {
  webhookEnvelopeSchema.parse(payload);

  const repository = await requireRepository(client, payload);
  const review = normalizeReview(
    parseNested(githubReviewSchema, payload, "review")
  );

  await client.$transaction(async (tx) => {
    const { pullRequestId } = await upsertPullRequestFromPayload(
      tx,
      repository,
      payload
    );

    await upsertPullRequestReview(tx, {
      organizationId: repository.organizationId,
      repositoryId: repository.id,
      pullRequestId,
      review
    });
  });

  return { outcome: "processed", detail: `review ${action ?? "submitted"}` };
};

/** `pull_request_review_comment`: created, edited, deleted. */
const applyReviewCommentEvent = async (
  client: PrismaClient,
  action: string | null,
  payload: unknown
): Promise<ApplyOutcome> => {
  webhookEnvelopeSchema.parse(payload);

  const repository = await requireRepository(client, payload);
  const comment = normalizeReviewComment(
    parseNested(githubReviewCommentSchema, payload, "comment")
  );

  if (action === "deleted") {
    await client.$transaction(async (tx) => {
      await tombstoneReviewComment(tx, {
        repositoryId: repository.id,
        githubCommentId: comment.githubCommentId,
        deletedAt: new Date()
      });
    });

    return { outcome: "processed", detail: "review comment tombstoned" };
  }

  await client.$transaction(async (tx) => {
    const { pullRequestId } = await upsertPullRequestFromPayload(
      tx,
      repository,
      payload
    );

    await upsertReviewComment(tx, {
      organizationId: repository.organizationId,
      repositoryId: repository.id,
      pullRequestId,
      comment
    });
  });

  return { outcome: "processed", detail: "review comment upserted" };
};

/** `label`: repository label created, edited, deleted. */
const applyLabelEvent = async (
  client: PrismaClient,
  action: string | null,
  payload: unknown
): Promise<ApplyOutcome> => {
  webhookEnvelopeSchema.parse(payload);

  const repository = await requireRepository(client, payload);
  const label = parseNested(githubLabelSchema, payload, "label");
  const githubLabelId =
    typeof label.id === "number" ? BigInt(label.id) : null;

  if (action === "deleted") {
    if (githubLabelId === null) {
      return { outcome: "ignored", reason: "label payload has no id" };
    }

    await client.$transaction(async (tx) => {
      await tombstoneLabel(tx, {
        repositoryId: repository.id,
        githubLabelId,
        deletedAt: new Date()
      });
    });

    return { outcome: "processed", detail: "label tombstoned" };
  }

  await client.$transaction(async (tx) => {
    await upsertLabel(
      tx,
      { organizationId: repository.organizationId, repositoryId: repository.id },
      {
        githubLabelId,
        name: label.name,
        description: label.description ?? null,
        color: label.color
      }
    );
  });

  return { outcome: "processed", detail: `label ${action ?? "updated"}` };
};

/** `milestone`: created, edited, closed, opened, deleted. */
const applyMilestoneEvent = async (
  client: PrismaClient,
  action: string | null,
  payload: unknown
): Promise<ApplyOutcome> => {
  webhookEnvelopeSchema.parse(payload);

  const repository = await requireRepository(client, payload);
  const milestone = parseNested(githubMilestoneSchema, payload, "milestone");
  const githubMilestoneId = BigInt(milestone.id);

  if (action === "deleted") {
    await client.$transaction(async (tx) => {
      await tombstoneMilestone(tx, {
        repositoryId: repository.id,
        githubMilestoneId,
        deletedAt: new Date()
      });
    });

    return { outcome: "processed", detail: "milestone tombstoned" };
  }

  const dueOn = milestone.due_on ? new Date(milestone.due_on) : null;
  const closedAt = milestone.closed_at ? new Date(milestone.closed_at) : null;

  await client.$transaction(async (tx) => {
    await tx.milestone.upsert({
      where: {
        repositoryId_githubMilestoneId: {
          repositoryId: repository.id,
          githubMilestoneId
        }
      },
      create: {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        githubMilestoneId,
        number: milestone.number,
        title: milestone.title,
        description: milestone.description ?? null,
        state: milestone.state,
        dueOn,
        remoteCreatedAt: new Date(milestone.created_at),
        remoteUpdatedAt: new Date(milestone.updated_at),
        remoteClosedAt: closedAt
      },
      update: {
        number: milestone.number,
        title: milestone.title,
        description: milestone.description ?? null,
        state: milestone.state,
        dueOn,
        remoteUpdatedAt: new Date(milestone.updated_at),
        remoteClosedAt: closedAt,
        deletedAt: null
      },
      select: { id: true }
    });
  });

  return { outcome: "processed", detail: `milestone ${action ?? "updated"}` };
};

/**
 * `push`: commit metadata and contributor activity.
 *
 * The push payload contains only the commits in that push and may contain none
 * (force push, branch deletion, or a large push beyond GitHub's inline limit).
 * It is never treated as complete history; reconciliation recovers the rest from
 * the commits endpoint using the stored checkpoint.
 */
const applyPushEvent = async (
  client: PrismaClient,
  payload: unknown
): Promise<ApplyOutcome> => {
  webhookEnvelopeSchema.parse(payload);

  const repository = await requireRepository(client, payload);
  const record = asRecord(payload);

  const rawRef = record?.ref;
  const branch =
    typeof rawRef === "string" && rawRef.startsWith("refs/heads/")
      ? rawRef.slice("refs/heads/".length)
      : null;

  const rawCommits = record?.commits;
  const commits = Array.isArray(rawCommits) ? rawCommits : [];

  let stored = 0;

  for (const candidate of commits) {
    const parsed = githubPushCommitSchema.safeParse(candidate);

    // One unparseable commit must not fail the push.
    if (!parsed.success) {
      continue;
    }

    const commit = normalizePushCommit(parsed.data);

    await client.$transaction(async (tx) => {
      await upsertPushCommit(tx, {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        commit,
        branch
      });
    });

    stored += 1;
  }

  // Record the pusher even when the push carried no commits.
  const pusher = asRecord(record?.pusher);
  const pusherLogin =
    pusher && typeof pusher.name === "string" ? pusher.name : null;

  const senderParsed = githubUserSchema.safeParse(record?.sender);
  if (senderParsed.success) {
    await client.$transaction(async (tx) => {
      await touchContributor(tx, {
        organizationId: repository.organizationId,
        repositoryId: repository.id,
        actor: {
          githubId: BigInt(senderParsed.data.id),
          nodeId: senderParsed.data.node_id ?? null,
          login: senderParsed.data.login,
          avatarUrl: senderParsed.data.avatar_url ?? null,
          profileUrl: senderParsed.data.html_url ?? null,
          accountType: senderParsed.data.type === "Bot" ? "BOT" : "USER"
        },
        seenAt: new Date()
      });
    });
  }

  logger.debug(
    { repositoryId: repository.id, stored, branch, pusherLogin },
    "push event processed"
  );

  return { outcome: "processed", detail: `push stored ${stored} commits` };
};

/**
 * Dispatch table.
 *
 * Installation events change repository availability rather than domain data,
 * so they delegate to the installation service. `unsupported` is a recorded
 * outcome, never an error.
 */
export const applyWebhookDelivery = async (
  context: DeliveryContext
): Promise<ApplyOutcome> => {
  const { client, eventName, action, payload } = context;

  switch (eventName) {
    case "installation": {
      const result = await applyInstallationEvent(client, { action, payload });

      return result.outcome === "processed"
        ? { outcome: "processed", detail: result.detail }
        : { outcome: "ignored", reason: result.reason };
    }
    case "installation_repositories": {
      const result = await applyInstallationRepositoriesEvent(client, {
        action,
        payload
      });

      return result.outcome === "processed"
        ? { outcome: "processed", detail: result.detail }
        : { outcome: "ignored", reason: result.reason };
    }
    case "issues":
      return applyIssuesEvent(client, action, payload);
    case "issue_comment":
      return applyIssueCommentEvent(client, action, payload);
    case "pull_request":
      return applyPullRequestEvent(client, action, payload);
    case "pull_request_review":
      return applyReviewEvent(client, action, payload);
    case "pull_request_review_comment":
      return applyReviewCommentEvent(client, action, payload);
    case "label":
      return applyLabelEvent(client, action, payload);
    case "milestone":
      return applyMilestoneEvent(client, action, payload);
    case "push":
      return applyPushEvent(client, payload);
    default:
      logger.debug({ eventName }, "Unsupported webhook event");
      return {
        outcome: "unsupported",
        reason: `unsupported event: ${eventName}`
      };
  }
};
