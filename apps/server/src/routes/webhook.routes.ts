import { env } from "@backtrack/config";
import { Router } from "express";

import { ApiError } from "../errors.js";
import { rawBodyMiddleware } from "../github/webhooks/raw-body.js";
import { ingestWebhook } from "../github/webhooks/webhook.service.js";

/**
 * Public GitHub webhook endpoint.
 *
 * Mounted BEFORE `express.json()` in `app.ts`, and this router installs its own
 * raw-body reader. There is deliberately no `requireAuth`: GitHub authenticates
 * with an HMAC signature over the raw bytes, not a Backtrack session.
 */
const webhookRouter = Router();

webhookRouter.post(
  "/github/webhooks",
  rawBodyMiddleware({ limitBytes: env.WEBHOOK_BODY_LIMIT_MB * 1024 * 1024 }),
  async (request, response, next) => {
    try {
      const result = await ingestWebhook(request);

      // 2xx for accepted, duplicate and ignored deliveries alike: GitHub must
      // not retry any of them. Only a persistence failure yields a 5xx.
      response.status(result.status === "duplicate" ? 200 : 202).json({
        success: true,
        data: {
          deliveryId: result.deliveryId,
          status: result.status
        }
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * Exported for tests that need to assert behaviour of the raw-body path without
 * starting the whole application.
 */
export { webhookRouter, ApiError };
