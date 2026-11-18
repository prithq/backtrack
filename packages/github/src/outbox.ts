import { Prisma, prisma, type PrismaClient } from "@backtrack/database";

import { logger } from "@backtrack/logger";
import { z } from "zod";

/**
 * Transactional inbox + outbox.
 *
 * A webhook is acknowledged only after one PostgreSQL transaction has committed
 * both:
 *   1. a `WebhookDelivery` row (the inbox, unique on GitHub's delivery id), and
 *   2. an `OutboxEvent` row (the durable dispatch intent).
 *
 * Redis is never involved at this stage, so a Redis outage cannot lose an
 * accepted delivery. If the transaction fails the caller returns 5xx and GitHub
 * retries.
 */

/** Outbox event types dispatched by the worker. */
export const OUTBOX_EVENT_TYPES = {
  processWebhookDelivery: "webhook.delivery.received",
  requestSync: "github.sync.requested"
} as const;

/**
 * Payload of a user-triggered sync intent. It carries database identifiers
 * only; the dispatcher re-reads the repository and SyncRun before enqueuing.
 */
export const syncRequestOutboxPayloadSchema = z.object({
  repositoryId: z.string().min(1).max(128),
  syncRunId: z.string().min(1).max(128),
  syncType: z.enum(["initial", "incremental"])
});

export type SyncRequestOutboxPayload = z.infer<
  typeof syncRequestOutboxPayloadSchema
>;

export interface RecordDeliveryInput {
  deliveryId: string;
  eventName: string;
  action: string | null;
  installationId: string | null;
  githubInstallationId: bigint | null;
  githubRepositoryId: bigint | null;
  payload: unknown;
  payloadRetainedUntil: Date | null;
  /** When false the delivery is persisted as already-ignored (no dispatch). */
  supported: boolean;
  ignoreReason: string | null;
}

export type RecordDeliveryResult =
  | { status: "recorded"; webhookDeliveryId: string }
  | { status: "duplicate"; webhookDeliveryId: string };

/** True for Prisma's unique-constraint violation. */
const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === "P2002";

/**
 * Records a delivery and its outbox intent atomically.
 *
 * Duplicate deliveries are detected by the unique constraint rather than a
 * read-then-write, so two concurrent redeliveries cannot both insert.
 */
export const recordDelivery = async (
  client: PrismaClient,
  input: RecordDeliveryInput
): Promise<RecordDeliveryResult> => {
  try {
    return await client.$transaction(async (tx) => {
      const delivery = await tx.webhookDelivery.create({
        data: {
          deliveryId: input.deliveryId,
          eventName: input.eventName,
          action: input.action,
          installationId: input.installationId,
          githubInstallationId: input.githubInstallationId,
          githubRepositoryId: input.githubRepositoryId,
          payload:
            input.payload === null
              ? Prisma.JsonNull
              : (input.payload as Prisma.InputJsonValue),
          payloadRetainedUntil: input.payloadRetainedUntil,
          status: input.supported ? "RECEIVED" : "IGNORED",
          ignoreReason: input.ignoreReason,
          receivedAt: new Date()
        },
        select: { id: true }
      });

      if (input.supported) {
        await tx.outboxEvent.create({
          data: {
            eventType: OUTBOX_EVENT_TYPES.processWebhookDelivery,
            dedupeKey: `webhook-delivery:${input.deliveryId}`,
            payload: { webhookDeliveryId: delivery.id },
            status: "PENDING",
            availableAt: new Date()
          },
          select: { id: true }
        });
      }

      return { status: "recorded", webhookDeliveryId: delivery.id };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) {
      throw error;
    }

    // Redis is not involved, so a duplicate is a no-op: GitHub gets a 2xx and no
    // second domain mutation is scheduled.
    const existing = await client.webhookDelivery.findUnique({
      where: { deliveryId: input.deliveryId },
      select: { id: true }
    });

    if (!existing) {
      // The unique violation came from somewhere other than the delivery id
      // (for example the outbox dedupe key). Treat it as recorded so GitHub
      // stops redelivering; the dispatcher already owns the work.
      logger.warn(
        { deliveryId: input.deliveryId },
        "Webhook delivery persisted but outbox row already existed"
      );

      return { status: "duplicate", webhookDeliveryId: "" };
    }

    return { status: "duplicate", webhookDeliveryId: existing.id };
  }
};

/**
 * Claims due outbox rows for dispatch.
 *
 * Concurrency-safe across multiple dispatcher instances: each row is claimed
 * with a conditional update on `status` + `lockedAt`, and only the claimant sees
 * a non-zero count. Stale locks (older than `lockTtlMs`) are reclaimable so a
 * crashed dispatcher cannot strand work.
 */
export interface ClaimOptions {
  limit: number;
  lockedBy: string;
  lockTtlMs?: number;
}

export interface ClaimedOutboxEvent {
  id: string;
  eventType: string;
  dedupeKey: string;
  payload: unknown;
  attempts: number;
}

export const claimDueOutboxEvents = async (
  client: PrismaClient,
  options: ClaimOptions
): Promise<ClaimedOutboxEvent[]> => {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - (options.lockTtlMs ?? 60_000));

  const candidates = await client.outboxEvent.findMany({
    where: {
      status: "PENDING",
      availableAt: { lte: now },
      OR: [{ lockedAt: null }, { lockedAt: { lt: staleBefore } }]
    },
    orderBy: { availableAt: "asc" },
    take: options.limit,
    select: { id: true }
  });

  const claimed: ClaimedOutboxEvent[] = [];

  for (const candidate of candidates) {
    const result = await client.outboxEvent.updateMany({
      where: {
        id: candidate.id,
        status: "PENDING",
        OR: [{ lockedAt: null }, { lockedAt: { lt: staleBefore } }]
      },
      data: { lockedAt: now, lockedBy: options.lockedBy }
    });

    if (result.count !== 1) {
      // Another dispatcher won the race; skip it.
      continue;
    }

    const row = await client.outboxEvent.findUnique({
      where: { id: candidate.id },
      select: {
        id: true,
        eventType: true,
        dedupeKey: true,
        payload: true,
        attempts: true
      }
    });

    if (row) {
      claimed.push(row);
    }
  }

  return claimed;
};

/**
 * Marks a claimed event as published. Only called after `queue.add` succeeded.
 * The queue job uses a stable id, so a crash between add and this update can
 * only produce a duplicate submission, never a duplicate mutation.
 */
export const markOutboxPublished = async (
  client: PrismaClient,
  id: string
): Promise<void> => {
  await client.outboxEvent.update({
    where: { id },
    data: {
      status: "PUBLISHED",
      publishedAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      lastError: null
    }
  });
};

/**
 * Mark a claimed event as terminally failed. Used for payloads that can never
 * be dispatched (malformed) and for rows that exhausted their retry budget.
 * The row is kept for inspection and is no longer claimable because the
 * dispatcher only selects PENDING rows.
 */
export const failOutboxEvent = async (
  client: PrismaClient,
  input: { id: string; error: string }
): Promise<void> => {
  await client.outboxEvent.update({
    where: { id: input.id },
    data: {
      status: "FAILED",
      attempts: { increment: 1 },
      lastError: input.error.slice(0, 1_000),
      lockedAt: null,
      lockedBy: null
    }
  });
};

/** A malformed outbox payload: retrying the same row can never succeed. */
export class PermanentOutboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentOutboxError";
  }
}

/** Default retry budget when a caller does not supply a configured value. */
export const OUTBOX_MAX_ATTEMPTS_DEFAULT = 8;

export type OutboxReleaseOutcome = "retry" | "failed";

/**
 * Releases a claim after a failed dispatch and schedules a retry with
 * exponential backoff. Once the attempt budget is exhausted the row becomes
 * terminal `FAILED` instead of returning to PENDING forever.
 */
export const releaseOutboxForRetry = async (
  client: PrismaClient,
  input: {
    id: string;
    error: string;
    attempts: number;
    maxAttempts?: number;
  }
): Promise<OutboxReleaseOutcome> => {
  const maxAttempts = input.maxAttempts ?? OUTBOX_MAX_ATTEMPTS_DEFAULT;
  const nextAttempts = input.attempts + 1;

  if (nextAttempts >= maxAttempts) {
    await client.outboxEvent.update({
      where: { id: input.id },
      data: {
        status: "FAILED",
        attempts: nextAttempts,
        lastError: input.error.slice(0, 1_000),
        lockedAt: null,
        lockedBy: null
      }
    });

    return "failed";
  }

  const backoffMs = Math.min(1_000 * 2 ** input.attempts, 5 * 60_000);

  await client.outboxEvent.update({
    where: { id: input.id },
    data: {
      status: "PENDING",
      attempts: nextAttempts,
      availableAt: new Date(Date.now() + backoffMs),
      lastError: input.error.slice(0, 1_000),
      lockedAt: null,
      lockedBy: null
    }
  });

  return "retry";
};
