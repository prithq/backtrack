import type { RequestHandler } from "express";
import type { IncomingMessage } from "node:http";

import { ApiError } from "../../errors.js";

/**
 * Raw-body capture for the GitHub webhook route.
 *
 * GitHub signs the exact bytes it sends. Any parse-then-reserialize step would
 * change those bytes and break verification (or, worse, verify something other
 * than what is processed). This middleware therefore buffers the stream itself
 * and never lets `express.json()` see the request.
 *
 * Behaviour:
 *  - only `application/json` is accepted (GitHub always sends it);
 *  - the body is capped at `limitBytes` and rejected with 413 beyond that;
 *  - on success `request.rawBody` holds the exact received bytes.
 */

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      rawBody?: Buffer;
    }
  }
}

export interface RawBodyOptions {
  limitBytes: number;
}

/**
 * Body-read failure. Extends `ApiError` so the central error middleware
 * serializes it with the correct status and a stable machine-readable code
 * instead of treating it as an internal error.
 */
export class RawBodyError extends ApiError {
  constructor(
    status: number,
    code: "VALIDATION_ERROR" | "UNSUPPORTED_MEDIA_TYPE" | "PAYLOAD_TOO_LARGE",
    message: string
  ) {
    super(status, code, message);
    this.name = "RawBodyError";
  }
}

export const rawBodyMiddleware = (
  options: RawBodyOptions
): RequestHandler => {
  return (request, _response, next) => {
    const contentType = request.headers["content-type"] ?? "";

    // GitHub sends `application/json` (optionally with a charset). A `+json`
    // suffix is accepted for completeness; anything else is not a webhook.
    if (!/^application\/json\b/i.test(contentType)) {
      next(
        new RawBodyError(
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          "Expected application/json"
        )
      );
      return;
    }

    const declaredLength = Number(request.headers["content-length"] ?? "0");

    if (Number.isFinite(declaredLength) && declaredLength > options.limitBytes) {
      next(new RawBodyError(413, "PAYLOAD_TOO_LARGE", "Payload too large"));
      return;
    }

    const chunks: Buffer[] = [];
    let received = 0;
    let finished = false;

    const fail = (error: RawBodyError): void => {
      if (finished) {
        return;
      }
      finished = true;
      // Stop reading; the socket is closed by Express once we respond.
      request.destroy();
      next(error);
    };

    request.on("data", (chunk: Buffer) => {
      if (finished) {
        return;
      }

      received += chunk.length;

      if (received > options.limitBytes) {
        fail(new RawBodyError(413, "PAYLOAD_TOO_LARGE", "Payload too large"));
        return;
      }

      chunks.push(chunk);
    });

    request.on("error", () => {
      fail(
        new RawBodyError(400, "VALIDATION_ERROR", "Unable to read request body")
      );
    });

    request.on("end", () => {
      if (finished) {
        return;
      }

      finished = true;

      if (received === 0) {
        next(new RawBodyError(400, "VALIDATION_ERROR", "Empty request body"));
        return;
      }

      request.rawBody = Buffer.concat(chunks, received);
      next();
    });
  };
};

/** Narrow helper: returns the buffered body or throws a 400. */
export const getRawBody = (request: IncomingMessage & { rawBody?: Buffer }): Buffer => {
  if (!request.rawBody) {
    throw new RawBodyError(400, "VALIDATION_ERROR", "Request body is not buffered");
  }

  return request.rawBody;
};
