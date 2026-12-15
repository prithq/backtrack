import { Router } from "express";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  evaluateRepositoryPolicy,
  getRepositoryPolicy,
  listPolicyEvaluations,
  syncRepositoryPolicy,
  validateRepositoryPolicy
} from "../policy/service.js";
import { policyRepositoryParamsSchema } from "../policy/schemas.js";

/**
 * Repository policy-as-code and shadow-mode evaluation API.
 *
 * All routes require a session and re-verify workspace membership and
 * repository scope in the service. Evaluation is deterministic and bounded;
 * no route calls the GitHub write action system.
 */
const policyRouter = Router();

const params = (input: unknown) =>
  parseInput(policyRepositoryParamsSchema, input);

policyRouter.get(
  "/:organizationId/repositories/:repositoryId/policy",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = params(request.params);
      const data = await getRepositoryPolicy(request, organizationId, repositoryId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

policyRouter.post(
  "/:organizationId/repositories/:repositoryId/policy/sync",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = params(request.params);
      const data = await syncRepositoryPolicy(request, organizationId, repositoryId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

policyRouter.post(
  "/:organizationId/repositories/:repositoryId/policy/validate",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = params(request.params);
      const data = await validateRepositoryPolicy(
        request,
        organizationId,
        repositoryId,
        request.body
      );
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

policyRouter.get(
  "/:organizationId/repositories/:repositoryId/policy/evaluations",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = params(request.params);
      const data = await listPolicyEvaluations(
        request,
        organizationId,
        repositoryId,
        request.query
      );
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

policyRouter.post(
  "/:organizationId/repositories/:repositoryId/policy/evaluate",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = params(request.params);
      const data = await evaluateRepositoryPolicy(
        request,
        organizationId,
        repositoryId,
        request.query,
        request.header("idempotency-key")
      );
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

export { policyRouter };
