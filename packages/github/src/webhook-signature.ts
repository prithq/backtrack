import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * GitHub webhook signature verification.
 *
 * Security requirements implemented here:
 *  - the HMAC is computed over the exact raw request bytes, never over a
 *    reserialized object;
 *  - comparison is `crypto.timingSafeEqual`, never `===`;
 *  - a missing, malformed or wrong-length signature is rejected before the
 *    payload is parsed or persisted;
 *  - nothing about the secret or the digest is logged.
 */

export interface WebhookSignatureInput {
  /** Raw request body bytes exactly as received. */
  rawBody: Buffer;
  /** Value of `X-Hub-Signature-256`. */
  signatureHeader: string | undefined;
  secret: string;
}

export type SignatureVerificationResult =
  | { ok: true }
  | {
      ok: false;
      reason: "missing_signature" | "malformed_signature" | "invalid_signature";
    };

const SHA256_PREFIX = "sha256=";
const SHA256_HEX_LENGTH = 64;

/** True when the header has the exact expected shape. */
export const isWellFormedSignature = (header: string): boolean => {
  if (!header.startsWith(SHA256_PREFIX)) {
    return false;
  }

  const digest = header.slice(SHA256_PREFIX.length);

  return digest.length === SHA256_HEX_LENGTH && /^[0-9a-f]+$/i.test(digest);
};

/**
 * Verifies `X-Hub-Signature-256`.
 *
 * Order matters: shape is validated first (so `timingSafeEqual` never receives
 * buffers of different lengths, which would throw), then a constant-time
 * comparison decides the result.
 */
export const verifyWebhookSignature = (
  input: WebhookSignatureInput
): SignatureVerificationResult => {
  const header = input.signatureHeader?.trim();

  if (!header) {
    return { ok: false, reason: "missing_signature" };
  }

  if (!isWellFormedSignature(header)) {
    return { ok: false, reason: "malformed_signature" };
  }

  const provided = Buffer.from(header.slice(SHA256_PREFIX.length), "hex");
  const expected = createHmac("sha256", input.secret)
    .update(input.rawBody)
    .digest();

  // Both buffers are 32 bytes at this point, so the comparison is safe and
  // constant-time.
  if (provided.length !== expected.length) {
    return { ok: false, reason: "malformed_signature" };
  }

  if (!timingSafeEqual(provided, expected)) {
    return { ok: false, reason: "invalid_signature" };
  }

  return { ok: true };
};

/** Computes a signature. Exposed for tests and for documented local tooling. */
export const computeWebhookSignature = (
  rawBody: Buffer,
  secret: string
): string =>
  `${SHA256_PREFIX}${createHmac("sha256", secret).update(rawBody).digest("hex")}`;

/**
 * GitHub delivery/event headers, validated as untrusted input.
 * Header names are case-insensitive in HTTP but Express exposes them
 * lower-cased.
 */
export interface WebhookHeaders {
  deliveryId: string;
  eventName: string;
}

export type HeaderParseResult =
  | { ok: true; headers: WebhookHeaders }
  | { ok: false; reason: string };

const DELIVERY_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

export const parseWebhookHeaders = (input: {
  deliveryId: string | undefined;
  eventName: string | undefined;
}): HeaderParseResult => {
  const deliveryId = input.deliveryId?.trim();
  const eventName = input.eventName?.trim();

  if (!deliveryId) {
    return { ok: false, reason: "missing X-GitHub-Delivery" };
  }

  // GitHub delivery ids are UUIDs. Rejecting anything else keeps the unique
  // inbox key well-formed and prevents unbounded attacker-controlled strings.
  if (!DELIVERY_ID_PATTERN.test(deliveryId)) {
    return { ok: false, reason: "invalid X-GitHub-Delivery" };
  }

  if (!eventName) {
    return { ok: false, reason: "missing X-GitHub-Event" };
  }

  if (!EVENT_NAME_PATTERN.test(eventName)) {
    return { ok: false, reason: "invalid X-GitHub-Event" };
  }

  return { ok: true, headers: { deliveryId, eventName } };
};
