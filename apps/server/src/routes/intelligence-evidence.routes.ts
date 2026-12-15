import { Router } from "express";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  intelligenceIdempotencyKeySchema,
  intelligenceIssueParamsSchema
} from "../intelligence/evidence/schemas.js";
import {
  getItemIntelligence,
  recordIntelligenceDecision
} from "../intelligence/evidence/service.js";
import { getWorkspaceInsights } from "../intelligence/evidence/insights.js";

/**
 * Evidence-based maintenance intelligence API.
 *
 * Every route requires a session and verifies workspace membership in the
 * service. Analysis is deterministic over persisted rows; decisions are
 * append-only maintainer observations, never GitHub mutations.
 */
const evidenceRouter = Router();

const issueParams = intelligenceIssueParamsSchema;

/** GET .../intelligence/items/:issueId */
evidenceRouter.get(
  "/:organizationId/intelligence/items/:issueId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, issueId } = parseInput(issueParams, request.params);
      const data = await getItemIntelligence(request, organizationId, issueId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** POST .../intelligence/items/:issueId/decisions */
evidenceRouter.post(
  "/:organizationId/intelligence/items/:issueId/decisions",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, issueId } = parseInput(issueParams, request.params);
      const idempotencyKey = parseInput(
        intelligenceIdempotencyKeySchema,
        request.header("idempotency-key")
      );
      const result = await recordIntelligenceDecision(
        request,
        organizationId,
        issueId,
        idempotencyKey,
        request.body
      );
      response.status(result.replayed ? 200 : 201).json({
        success: true,
        data: result.decision,
        meta: { replayed: result.replayed }
      });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../intelligence/insights?repositoryId= */
evidenceRouter.get(
  "/:organizationId/intelligence/insights",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        issueParams.pick({ organizationId: true }),
        request.params
      );
      const data = await getWorkspaceInsights(request, organizationId, request.query);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

export { evidenceRouter };
