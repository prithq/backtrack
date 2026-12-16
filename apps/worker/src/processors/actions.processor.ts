import { randomUUID } from "node:crypto";

import { prisma, type Prisma } from "@backtrack/database";
import { logger } from "@backtrack/logger";
import {
  executeGitHubAction,
  getInstallationOctokitForApp,
  GitHubRequestFailure,
  RateLimiter,
  withGitHubRetry,
  type ActionCode,
  type ActionExecutionInput,
  type ActionExecutionResult,
  type InstallationOctokit
} from "@backtrack/github";
import { JOB_NAMES, parseJobPayload } from "@backtrack/queue";
import type { Job } from "bullmq";

import { scheduleActionNotification } from "../notifications/events.js";

/**
 * Action processor.
 *
 * Claims one durable action row, re-checks authorization state, executes one
 * idempotent GitHub operation, and records the terminal outcome. A transient
 * failure resets the row to PENDING and throws so BullMQ's bounded retry budget
 * can run; a permanent failure is recorded once and the job succeeds so it is
 * not retried pointlessly.
 *
 * Notification scheduling is best effort and never changes the action outcome:
 * if the outbox insert cannot be committed, the action is still marked terminal
 * and a later retry can schedule the notification. A successful GitHub write is
 * never reported as failed because notification work failed.
 */

const STALE_RUNNING_MS = 2 * 60 * 1_000;

const DB_TO_ACTION: Record<string, ActionCode> = {
  ISSUE_CLOSE: "issue.close",
  ISSUE_REOPEN: "issue.reopen",
  ISSUE_ASSIGN: "issue.assign",
  ISSUE_UNASSIGN: "issue.unassign",
  ISSUE_ADD_LABEL: "issue.add_label",
  ISSUE_REMOVE_LABEL: "issue.remove_label",
  PULL_CLOSE: "pull.close",
  PULL_REOPEN: "pull.reopen"
};

const payloadRecord = (value: unknown): { login?: string; label?: string } => {
  if (typeof value !== "object" || value === null) return {};
  const record = value as Record<string, unknown>;
  return {
    ...(typeof record.login === "string" ? { login: record.login } : {}),
    ...(typeof record.label === "string" ? { label: record.label } : {})
  };
};

const permissionsRecord = (value: unknown): Record<string, string> | null => {
  if (typeof value !== "object" || value === null) return null;
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") result[key] = entry;
  }
  return Object.keys(result).length > 0 ? result : null;
};

export interface ActionProcessorDeps {
  client?: typeof prisma;
  getInstallationOctokit?: typeof getInstallationOctokitForApp;
  runAction?: (
    octokit: InstallationOctokit,
    input: ActionExecutionInput
  ) => Promise<ActionExecutionResult>;
  now?: () => Date;
}

const runOnGitHub = async (
  octokit: InstallationOctokit,
  input: ActionExecutionInput
): Promise<ActionExecutionResult> =>
  withGitHubRetry(
    () => executeGitHubAction(octokit, input),
    octokit,
    new RateLimiter()
  );

const completeAction = async (
  client: typeof prisma,
  actionId: string,
  executionToken: string,
  data: Prisma.MaintenanceActionUpdateManyMutationInput
): Promise<boolean> => {
  let updated = false;

  try {
    await client.$transaction(async (tx) => {
      const result = await tx.maintenanceAction.updateMany({
        where: { id: actionId, status: "RUNNING", executionToken },
        data
      });

      if (result.count === 1) {
        await scheduleActionNotification(tx, actionId);
        updated = true;
      }
    });

    return updated;
  } catch (error) {
    // The action outcome is authoritative. If the notification/outbox insert in
    // the transaction failed, persist the terminal state on its own and log the
    // notification scheduling failure. Only a failure to persist the action
    // state itself is allowed to reject this call and trigger a job retry.
    logger.error(
      {
        actionId,
        err: { message: error instanceof Error ? error.message : "unknown" }
      },
      "Terminal action transaction failed; retrying status-only update"
    );

    const result = await client.maintenanceAction.updateMany({
      where: { id: actionId, status: "RUNNING", executionToken },
      data
    });

    if (result.count === 1) {
      await scheduleActionNotification(client, actionId).catch((scheduleError) => {
        logger.error(
          {
            actionId,
            err: {
              message:
                scheduleError instanceof Error ? scheduleError.message : "unknown"
            }
          },
          "Could not schedule action notification"
        );
      });
    }

    return result.count === 1;
  }
};

const failAction = async (
  client: typeof prisma,
  actionId: string,
  executionToken: string,
  code: string,
  message: string
): Promise<void> => {
  await completeAction(client, actionId, executionToken, {
    status: "FAILED",
    errorCode: code,
    errorMessage: message.slice(0, 1_000),
    completedAt: new Date()
  });
};

const resetForRetry = async (
  client: typeof prisma,
  actionId: string,
  executionToken: string,
  message: string
): Promise<void> => {
  await client.maintenanceAction.updateMany({
    where: { id: actionId, status: "RUNNING", executionToken },
    data: {
      status: "PENDING",
      errorCode: "RETRYING",
      errorMessage: message.slice(0, 1_000),
      executionToken: null
    }
  });
};

const classify = (
  error: unknown
): { code: string; message: string; retryable: boolean; status: number | null } => {
  if (error instanceof GitHubRequestFailure) {
    const status = error.status;
    if (status === 401 || status === 403) {
      return {
        code: "GITHUB_PERMISSION_MISSING",
        message: error.message,
        retryable: false,
        status
      };
    }
    if (status === 404) {
      return {
        code: "GITHUB_NOT_FOUND",
        message: error.message,
        retryable: false,
        status
      };
    }
    if (status === 409 || status === 422) {
      return {
        code: "STALE_STATE",
        message: error.message,
        retryable: false,
        status
      };
    }
    return {
      code: "GITHUB_TRANSIENT",
      message: error.message,
      retryable:
        status === null || status === 429 || (status !== null && status >= 500),
      status
    };
  }

  return {
    code: "GITHUB_ERROR",
    message: error instanceof Error ? error.message : "GitHub action failed",
    retryable: false,
    status: null
  };
};

export const runActionJob = async (
  job: Job,
  deps: ActionProcessorDeps = {}
): Promise<void> => {
  const client = deps.client ?? prisma;
  const getOctokit = deps.getInstallationOctokit ?? getInstallationOctokitForApp;
  const runAction = deps.runAction ?? runOnGitHub;
  const now = deps.now?.() ?? new Date();
  const payload = parseJobPayload(JOB_NAMES.executeGitHubAction, job.data);

  const initial = await client.maintenanceAction.findUnique({
    where: { id: payload.actionId },
    select: {
      createdAt: true,
      recoveredAt: true,
      repository: { select: { installation: { select: { verifiedAt: true } } } },
      status: true,
      startedAt: true,
      updatedAt: true,
      recoveryCount: true
    }
  });

  if (!initial) {
    logger.warn({ actionId: payload.actionId }, "Action skipped: row no longer exists");
    return;
  }

  // A new proof never automatically replays an older authorization generation.
  // Leave the original status and any ambiguous remote outcome intact.
  const proof = initial.repository.installation.verifiedAt;
  if (!proof || (initial.recoveredAt ?? initial.createdAt) < proof) return;

  if (initial.status === "SUCCEEDED" || initial.status === "FAILED") {
    return;
  }

  const staleRunning =
    initial.status === "RUNNING" &&
    now.getTime() - initial.updatedAt.getTime() > STALE_RUNNING_MS;

  if (initial.status !== "PENDING" && !staleRunning) {
    return;
  }

  const executionToken = randomUUID();
  const claimed = await client.maintenanceAction.updateMany({
    where: {
      id: payload.actionId,
      repository: { installation: { verifiedAt: proof } },
      OR: [
        { status: "PENDING" },
        {
          status: "RUNNING",
          updatedAt: { lt: new Date(now.getTime() - STALE_RUNNING_MS) }
        }
      ]
    },
    data: {
      status: "RUNNING",
      startedAt: initial.startedAt ?? now,
      executionToken,
      errorCode: null,
      errorMessage: null
    }
  });

  if (claimed.count !== 1) {
    return;
  }

  const action = await client.maintenanceAction.findUnique({
    where: { id: payload.actionId },
    include: {
      repository: {
        select: {
          id: true,
          name: true,
          fullName: true,
          ownerLogin: true,
          availability: true,
          isArchived: true,
          installation: {
            select: {
              verifiedAt: true,
              githubInstallationId: true,
              status: true,
              deletedAt: true,
              permissions: true
            }
          }
        }
      }
    }
  });

  if (!action || action.executionToken !== executionToken ||
      action.repository.installation.verifiedAt?.getTime() !== proof.getTime()) return;

  const finalAttempt =
    job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
  const repository = action.repository;

  if (
    repository.installation.deletedAt ||
    repository.installation.status !== "ACTIVE"
  ) {
    await failAction(client, action.id, executionToken, "TARGET_UNAVAILABLE", "The GitHub App installation is not active.");
    return;
  }

  if (repository.availability !== "AVAILABLE" || repository.isArchived) {
    await failAction(client, action.id, executionToken, "TARGET_UNAVAILABLE", "The repository is not available for writes.");
    return;
  }

  const permissions = permissionsRecord(repository.installation.permissions);

  if (!permissions || permissions.issues !== "write") {
    await failAction(
      client,
      action.id,
      executionToken,
      "GITHUB_PERMISSION_MISSING",
      "The GitHub App needs issues: write to perform this action."
    );
    return;
  }

  const target = await client.issue.findFirst({
    where: {
      id: action.targetIssueId,
      organizationId: action.organizationId,
      repositoryId: action.repositoryId
    },
    select: {
      state: true,
      remoteUpdatedAt: true,
      pullRequest: { select: { state: true, merged: true } }
    }
  });

  if (!target) {
    await failAction(client, action.id, executionToken, "GITHUB_NOT_FOUND", "The issue or pull request no longer exists.");
    return;
  }

  // A reversal may run before the webhook has updated local state; GitHub's
  // current state is authoritative there. Normal actions still reject a local
  // change made after the confirmation view was rendered.
  if (!action.undoOfActionId && initial.recoveryCount === 0) {
    const currentState = target.pullRequest?.merged
      ? "merged"
      : target.state === "CLOSED"
        ? "closed"
        : "open";
    if (currentState !== action.targetStateAtRequest) {
      await failAction(
        client,
        action.id,
        executionToken,
        "STALE_STATE",
        "The conversation changed after the action was confirmed."
      );
      return;
    }
    if (
      action.expectedUpdatedAt &&
      action.expectedUpdatedAt.getTime() !== target.remoteUpdatedAt.getTime()
    ) {
      await failAction(
        client,
        action.id,
        executionToken,
        "STALE_STATE",
        "The conversation was updated after the action was confirmed."
      );
      return;
    }
  }

  const stillAuthorized = async () => Boolean(await client.maintenanceAction.findFirst({
    where: { id: action.id, executionToken, status: "RUNNING",
      repository: { installation: { verifiedAt: proof, status: "ACTIVE", deletedAt: null } } },
    select: { id: true }
  }));
  if (!await stillAuthorized()) return;
  const octokit = await getOctokit(Number(repository.installation.githubInstallationId));

  if (!octokit) {
    await failAction(client, action.id, executionToken, "GITHUB_UNAVAILABLE", "GitHub is not configured or the installation is unreachable.");
    return;
  }

  if (!await stillAuthorized()) return;
  // The production client is per job. Recheck on remote preflight, writes and retries.
  if (!deps.getInstallationOctokit) octokit.hook.before("request", async () => {
    if (!await stillAuthorized()) throw new Error("Installation authorization changed");
  });
  const actionCode = DB_TO_ACTION[action.action];
  const request = payloadRecord(action.requestPayload);

  let result: ActionExecutionResult;

  try {
    result = await runAction(octokit, {
      owner: repository.ownerLogin,
      repo: repository.name,
      issueNumber: action.targetNumber,
      action: actionCode,
      ...request
    });
  } catch (error) {
    if (!await stillAuthorized()) return;
    const failure = classify(error);

    if (failure.retryable && !finalAttempt) {
      await resetForRetry(client, action.id, executionToken, failure.message);
      throw error;
    }

    await failAction(
      client,
      action.id,
      executionToken,
      failure.retryable ? "GITHUB_OUTCOME_UNKNOWN" : failure.code,
      failure.message
    );
    return;
  }

  // The GitHub write succeeded. Persisting the terminal state is critical, so a
  // database failure rejects the job for retry; it must not be classified as a
  // GitHub failure and must not mark the action failed.
  await completeAction(client, action.id, executionToken, {
    status: "SUCCEEDED",
    resultPayload: result as unknown as Prisma.InputJsonValue,
    errorCode: null,
    errorMessage: null,
    completedAt: new Date()
  });
};
