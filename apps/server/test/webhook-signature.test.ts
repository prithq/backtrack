import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import {
  computeWebhookSignature,
  isWellFormedSignature,
  parseWebhookHeaders,
  verifyWebhookSignature
} from "@backtrack/github";

/**
 * Webhook security unit tests. These run without a database or Redis.
 */

const SECRET = "unit-test-webhook-secret";
const BODY = Buffer.from(
  JSON.stringify({ action: "opened", issue: { id: 1 } }),
  "utf8"
);

describe("webhook signature verification", () => {
  it("accepts a signature computed over the raw bytes", () => {
    const result = verifyWebhookSignature({
      rawBody: BODY,
      signatureHeader: computeWebhookSignature(BODY, SECRET),
      secret: SECRET
    });

    assert.deepEqual(result, { ok: true });
  });

  it("rejects a missing signature", () => {
    const result = verifyWebhookSignature({
      rawBody: BODY,
      signatureHeader: undefined,
      secret: SECRET
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, "missing_signature");
    }
  });

  it("rejects a malformed signature before any comparison", () => {
    for (const header of [
      "sha256=abc",
      "sha1=deadbeef",
      "deadbeef",
      `sha256=${"z".repeat(64)}`,
      "sha256="
    ]) {
      const result = verifyWebhookSignature({
        rawBody: BODY,
        signatureHeader: header,
        secret: SECRET
      });

      assert.equal(result.ok, false, `header should be rejected: ${header}`);
      if (!result.ok) {
        assert.equal(result.reason, "malformed_signature");
      }
    }
  });

  it("rejects a valid-looking signature from the wrong secret", () => {
    const result = verifyWebhookSignature({
      rawBody: BODY,
      signatureHeader: computeWebhookSignature(BODY, "a-different-secret"),
      secret: SECRET
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.reason, "invalid_signature");
    }
  });

  it("verifies raw bytes, not a reserialized object", () => {
    // GitHub always signs compact JSON. A parse/serialize round trip that adds
    // whitespace or reorders keys must NOT verify, because the server would then
    // be processing different bytes than the ones that were signed.
    const reserialized = Buffer.from(
      JSON.stringify(JSON.parse(BODY.toString("utf8")), null, 2),
      "utf8"
    );

    assert.notEqual(reserialized.toString("utf8"), BODY.toString("utf8"));

    const usingOriginalSignature = verifyWebhookSignature({
      rawBody: reserialized,
      signatureHeader: computeWebhookSignature(BODY, SECRET),
      secret: SECRET
    });

    assert.equal(usingOriginalSignature.ok, false);

    // And a signature over the reserialized body is a different signature.
    assert.notEqual(
      computeWebhookSignature(reserialized, SECRET),
      computeWebhookSignature(BODY, SECRET)
    );
  });

  it("detects single-byte tampering", () => {
    const tampered = Buffer.from(BODY);
    tampered[10] = tampered[10] === 0x7b ? 0x7c : tampered[10] ^ 0x01;

    const result = verifyWebhookSignature({
      rawBody: tampered,
      signatureHeader: computeWebhookSignature(BODY, SECRET),
      secret: SECRET
    });

    assert.equal(result.ok, false);
  });

  it("is case-insensitive in the hex digest, like GitHub", () => {
    const signature = createHmac("sha256", SECRET).update(BODY).digest("hex");

    const result = verifyWebhookSignature({
      rawBody: BODY,
      signatureHeader: `sha256=${signature.toUpperCase()}`,
      secret: SECRET
    });

    assert.deepEqual(result, { ok: true });
  });
});

describe("webhook signature shape", () => {
  it("accepts exactly sha256= + 64 hex characters", () => {
    assert.equal(isWellFormedSignature(`sha256=${"a".repeat(64)}`), true);
    assert.equal(isWellFormedSignature(`sha256=${"A".repeat(64)}`), true);
    assert.equal(isWellFormedSignature(`sha256=${"a".repeat(63)}`), false);
    assert.equal(isWellFormedSignature(`sha256=${"a".repeat(65)}`), false);
    assert.equal(isWellFormedSignature(`sha256=${"g".repeat(64)}`), false);
    assert.equal(isWellFormedSignature(`SHA256=${"a".repeat(64)}`), false);
  });
});

describe("webhook headers", () => {
  it("accepts a UUID delivery id and a normal event name", () => {
    const result = parseWebhookHeaders({
      deliveryId: "01234567-89ab-cdef-0123-456789abcdef",
      eventName: "pull_request_review_comment"
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.headers.eventName, "pull_request_review_comment");
    }
  });

  it("rejects a missing delivery id", () => {
    const result = parseWebhookHeaders({ deliveryId: undefined, eventName: "issues" });
    assert.equal(result.ok, false);
  });

  it("rejects a non-UUID delivery id", () => {
    const result = parseWebhookHeaders({
      deliveryId: "not-a-uuid",
      eventName: "issues"
    });

    assert.equal(result.ok, false);
  });

  it("rejects an event name that is not a simple token", () => {
    const result = parseWebhookHeaders({
      deliveryId: "01234567-89ab-cdef-0123-456789abcdef",
      eventName: "../../etc/passwd"
    });

    assert.equal(result.ok, false);
  });
});
