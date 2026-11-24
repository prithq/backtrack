import { Router } from "express";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  createAction,
  createBulkActions,
  getAction,
  getActionCapabilities,
  getWorkspaceAction,
  listActions,
  listWorkspaceActions,
  previewBulkActions,
  undoAction,
  undoWorkspaceAction
} from "../actions/service.js";
import {
  actionParamsSchema,
  actionRequestSchema,
  idempotencyKeySchemaExport,
  repositoryActionParamsSchema,
  workspaceActionParamsSchema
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

/** GET .../workspaces/:organizationId/actions?repositoryId=&status=&action= */
actionsRouter.get(
  "/:organizationId/actions",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        workspaceActionParamsSchema.pick({ organizationId: true }),
        request.params
      );
      const data = await listWorkspaceActions(request, organizationId, request.query);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../workspaces/:organizationId/actions/:actionId */
actionsRouter.get(
  "/:organizationId/actions/:actionId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, actionId } = parseInput(
        workspaceActionParamsSchema,
        request.params
      );
      const data = await getWorkspaceAction(request, organizationId, actionId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** POST .../workspaces/:organizationId/actions/:actionId/undo */
actionsRouter.post(
  "/:organizationId/actions/:actionId/undo",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, actionId } = parseInput(
        workspaceActionParamsSchema,
        request.params
      );
      const key = idempotencyKey(request.header("idempotency-key"));
      const result = await undoWorkspaceAction(
        request,
        organizationId,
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

/** POST .../repositories/:repositoryId/actions/bulk/preview */
actionsRouter.post(
  "/:organizationId/repositories/:repositoryId/actions/bulk/preview",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryActionParamsSchema,
        request.params
      );
      const data = await previewBulkActions(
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

/** POST .../repositories/:repositoryId/actions/bulk */
actionsRouter.post(
  "/:organizationId/repositories/:repositoryId/actions/bulk",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryActionParamsSchema,
        request.params
      );
      const key = idempotencyKey(request.header("idempotency-key"));
      const data = await createBulkActions(
        request,
        organizationId,
        repositoryId,
        key,
        request.body
      );
      response.status(202).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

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
