import { env } from "@backtrack/config";
import {
  getWebhookSecret,
  isSupportedAction,
  isSupportedWebhookEvent,
  parseWebhookHeaders,
  recordDelivery,
  verifyWebhookSignature,
  webhookEnvelopeSchema
} from "@backtrack/github";
import { logger } from "@backtrack/logger";
import { prisma } from "@backtrack/database";
import type { Request } from "express";

import { ApiError } from "../../errors.js";
import { getRawBody } from "./raw-body.js";

/**
 * Webhook ingestion service.
 *
 * Order is security-critical and must not be reordered:
 *   1. verify the HMAC over the exact raw bytes;
 *   2. validate the delivery/event headers;
 *   3. validate the payload shape;
 *   4. persist inbox + outbox in one transaction;
 *   5. respond 2xx.
 *
 * No GitHub API call and no Redis operation happens on this path: the handler
 * only proves authenticity and records durable intent. That is what keeps the
 * response far below GitHub's 10-second delivery timeout.
 */

export type WebhookIngestResult =
  | { status: "accepted"; deliveryId: string }
  | { status: "duplicate"; deliveryId: string }
  | { status: "ignored"; deliveryId: string; reason: string };

export interface IngestDeps {
  recordDelivery: typeof recordDelivery;
}

const DEFAULT_DEPS: IngestDeps = { recordDelivery };

export const ingestWebhook = async (
  request: Request,
  deps: IngestDeps = DEFAULT_DEPS
): Promise<WebhookIngestResult> => {
  const secret = getWebhookSecret();

  // No secret configured means verification is impossible. Returning 503 is
  // safer than accepting unverified deliveries.
  if (!secret) {
    throw new ApiError(
      503,
      "GITHUB_UNAVAILABLE",
      "GitHub webhook secret is not configured"
    );
  }

  const rawBody = getRawBody(request);

  // 1. Signature first: nothing else may run on unverified bytes.
  const signature = verifyWebhookSignature({
    rawBody,
    signatureHeader: request.header("x-hub-signature-256") ?? undefined,
    secret
  });

  if (!signature.ok) {
    logger.warn(
      { reason: signature.reason },
      "Rejected GitHub webhook with an invalid signature"
    );

    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Invalid webhook signature"
    );
  }

  // 2. Headers.
  const headers = parseWebhookHeaders({
    deliveryId: request.header("x-github-delivery"),
    eventName: request.header("x-github-event")
  });

  if (!headers.ok) {
    throw new ApiError(400, "VALIDATION_ERROR", headers.reason);
  }

  const { deliveryId, eventName } = headers.headers;

  let parsedBody: unknown;

  try {
    parsedBody = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "Payload is not valid JSON");
  }

  const envelope = webhookEnvelopeSchema.safeParse(parsedBody);

  if (!envelope.success) {
    throw new ApiError(400, "VALIDATION_ERROR", "Payload did not validate");
  }

  const action = envelope.data.action ?? null;
  const supportedEvent = isSupportedWebhookEvent(eventName);
  const supportedAction =
    supportedEvent && isSupportedAction(eventName, action);

  // Unknown events and actions are persisted as ignored so they are auditable,
  // but they never reach the worker and never fail the delivery.
  const supported = supportedEvent && supportedAction;

  const reason = !supportedEvent
    ? `unsupported event: ${eventName}`
    : !supportedAction
      ? `unsupported action: ${eventName}.${action ?? "none"}`
      : null;

  const installationId = envelope.data.installation
    ? BigInt(envelope.data.installation.id).toString()
    : null;
  const githubInstallationId = envelope.data.installation
    ? BigInt(envelope.data.installation.id)
    : null;
  const githubRepositoryId = envelope.data.repository
    ? BigInt(envelope.data.repository.id)
    : null;

  if (supported && (!githubInstallationId || !await prisma.gitHubInstallation.findFirst({
    where: { githubInstallationId, verifiedAt: { not: null } }, select: { id: true }
  }))) {
    return { status: "ignored", deliveryId, reason: "installation is not verified" };
  }

  // 3. Durable persistence. A failure here bubbles up as 5xx so GitHub retries.
  const result = await deps.recordDelivery(prisma, {
    deliveryId,
    eventName,
    action,
    installationId,
    githubInstallationId,
    githubRepositoryId,
    payload: supported ? parsedBody : null,
    payloadRetainedUntil: supported
      ? new Date(
          Date.now() + env.WEBHOOK_PAYLOAD_RETENTION_DAYS * 24 * 60 * 60 * 1_000
        )
      : null,
    supported,
    ignoreReason: reason
  });

  if (result.status === "duplicate") {
    logger.debug(
      { deliveryId, eventName },
      "Duplicate GitHub webhook delivery ignored"
    );

    return { status: "duplicate", deliveryId };
  }

  if (!supported) {
    logger.debug(
      { deliveryId, eventName, action, reason },
      "Unsupported GitHub webhook recorded as ignored"
    );

    return {
      status: "ignored",
      deliveryId,
      reason: reason ?? "unsupported"
    };
  }

  logger.debug({ deliveryId, eventName, action }, "GitHub webhook accepted");

  return { status: "accepted", deliveryId };
};
