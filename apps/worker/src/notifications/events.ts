import type { PrismaClient } from "@backtrack/database";
import {
  actionOutboxDedupeKey,
  attentionOutboxDedupeKey,
  githubOutboxDedupeKey,
  NOTIFICATION_OUTBOX_EVENT_TYPE,
  type AttentionTransitionEvent,
  type GithubActivityEvent
} from "@backtrack/shared";

/**
 * Durable notification scheduling.
 *
 * Every helper writes an outbox row in the caller's transaction when one is
 * available. The outbox dispatcher, not the domain processor, is responsible
 * for submitting the queue job, so a crash cannot silently drop a notification
 * event and notification work never delays have-to-succeed domain writes.
 *
 * The row payload is the shared notification event: identifiers plus a small
 * display snapshot. No GitHub payloads or secrets are stored.
 */

type OutboxWriter = Pick<PrismaClient, "outboxEvent">;

const upsertNotificationEvent = async (
  client: OutboxWriter,
  dedupeKey: string,
  payload: unknown
): Promise<void> => {
  await client.outboxEvent.upsert({
    where: { dedupeKey },
    create: {
      eventType: NOTIFICATION_OUTBOX_EVENT_TYPE,
      dedupeKey,
      payload: payload as never,
      status: "PENDING",
      availableAt: new Date()
    },
    // A retried domain write must not reset an event that a dispatcher already
    // published. The notification processor is idempotent; a fresh attempt gets
    // a fresh identity only when the underlying transition is genuinely new.
    update: {}
  });
};

export const scheduleActionNotification = async (
  client: OutboxWriter,
  actionId: string
): Promise<void> => {
  await upsertNotificationEvent(client, actionOutboxDedupeKey(actionId), {
    kind: "action.completed",
    actionId
  });
};

export const scheduleGithubActivityNotification = async (
  client: OutboxWriter,
  event: GithubActivityEvent
): Promise<void> => {
  await upsertNotificationEvent(
    client,
    githubOutboxDedupeKey(event.deliveryId, event.activity),
    event
  );
};

export const scheduleAttentionTransitionNotification = async (
  client: OutboxWriter,
  event: AttentionTransitionEvent
): Promise<void> => {
  await upsertNotificationEvent(
    client,
    attentionOutboxDedupeKey(event.stateId, event.transition, event.transitionKey),
    event
  );
};
