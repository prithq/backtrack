import { Router } from "express";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  createAction,
  getAction,
  getActionCapabilities,
  listActions,
  undoAction
} from "../actions/service.js";
import {
  actionParamsSchema,
  actionRequestSchema,
  idempotencyKeySchemaExport,
  repositoryActionParamsSchema
} from "../actions/schemas.js";

/**
 * Write-safe triage API.
 *
 * HTTP handlers validate, authorize, record durable intent, and return. GitHub
 * is never called on this path. A 202 means the action is queued; the client
 * polls the action resource for the terminal state.
 */

const actionsRouter = Router();

const idempotencyKey = (value: unknown): string => {
  if (Array.isArray(value)) value = value[0];
  return parseInput(idempotencyKeySchemaExport, value);
};

/** GET .../repositories/:repositoryId/actions/capabilities */
actionsRouter.get(
  "/:organizationId/repositories/:repositoryId/actions/capabilities",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryActionParamsSchema,
        request.params
      );
      const data = await getActionCapabilities(request, organizationId, repositoryId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../repositories/:repositoryId/actions?number=&limit=&offset= */
actionsRouter.get(
  "/:organizationId/repositories/:repositoryId/actions",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryActionParamsSchema,
        request.params
      );
      const data = await listActions(request, organizationId, repositoryId, request.query);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** POST .../repositories/:repositoryId/actions */
actionsRouter.post(
  "/:organizationId/repositories/:repositoryId/actions",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryActionParamsSchema,
        request.params
      );
      const key = idempotencyKey(request.header("idempotency-key"));
      const input = parseInput(actionRequestSchema, request.body);
      const result = await createAction(
        request,
        organizationId,
        repositoryId,
        key,
        input
      );

      response.status(result.replayed ? 200 : 202).json({
        success: true,
        data: result.action,
        meta: { replayed: result.replayed }
      });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../repositories/:repositoryId/actions/:actionId */
actionsRouter.get(
  "/:organizationId/repositories/:repositoryId/actions/:actionId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId, actionId } = parseInput(
        actionParamsSchema,
        request.params
      );
      const data = await getAction(request, organizationId, repositoryId, actionId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** POST .../repositories/:repositoryId/actions/:actionId/undo */
actionsRouter.post(
  "/:organizationId/repositories/:repositoryId/actions/:actionId/undo",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId, actionId } = parseInput(
        actionParamsSchema,
        request.params
      );
      const key = idempotencyKey(request.header("idempotency-key"));
      const result = await undoAction(
        request,
        organizationId,
        repositoryId,
        actionId,
        key
      );

      response.status(result.replayed ? 200 : 202).json({
        success: true,
        data: result.action,
        meta: { replayed: result.replayed }
      });
    } catch (error) {
      next(error);
    }
  }
);

export { actionsRouter };
