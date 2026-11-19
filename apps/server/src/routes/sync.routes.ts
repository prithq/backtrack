import { Router } from "express";
import { z } from "zod";

import { idSchema } from "@backtrack/shared";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  getSyncRun,
  listSyncRuns,
  parseSyncType,
  triggerSync
} from "../github/sync/sync.service.js";
import {
  getMetrics,
  listActivity,
  listContributors,
  listIssues,
  listPullRequests
} from "../github/query.js";

/**
 * Workspace-scoped Part 3 read and synchronization endpoints.
 *
 * Every handler runs `requireAuth` and, inside its service, a membership check
 * plus a repository lookup constrained to the organization in the path.
 */

const repositoryParamsSchema = z.object({
  organizationId: idSchema,
  repositoryId: idSchema
});

const syncRunParamsSchema = repositoryParamsSchema.extend({
  syncRunId: idSchema
});

const syncRouter = Router();

/**
 * POST /api/v1/workspaces/:organizationId/repositories/:repositoryId/sync
 * Creates a SyncRun and a durable outbox intent. Owners/admins only.
 */
syncRouter.post(
  "/:organizationId/repositories/:repositoryId/sync",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParamsSchema,
        request.params
      );
      const { type } = parseSyncType(request.body ?? {});

      const result = await triggerSync(request, {
        organizationId,
        repositoryId,
        type
      });

      response.status(202).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../sync-runs */
syncRouter.get(
  "/:organizationId/repositories/:repositoryId/sync-runs",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParamsSchema,
        request.params
      );

      const runs = await listSyncRuns(request, organizationId, repositoryId);
      response.json({ success: true, data: runs });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../sync-runs/:syncRunId */
syncRouter.get(
  "/:organizationId/repositories/:repositoryId/sync-runs/:syncRunId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId, syncRunId } = parseInput(
        syncRunParamsSchema,
        request.params
      );

      const run = await getSyncRun(
        request,
        organizationId,
        repositoryId,
        syncRunId
      );

      response.json({ success: true, data: run });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../issues */
syncRouter.get(
  "/:organizationId/repositories/:repositoryId/issues",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParamsSchema,
        request.params
      );

      const page = await listIssues(
        request,
        organizationId,
        repositoryId,
        request.query
      );

      response.json({ success: true, data: page });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../pulls */
syncRouter.get(
  "/:organizationId/repositories/:repositoryId/pulls",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParamsSchema,
        request.params
      );

      const page = await listPullRequests(
        request,
        organizationId,
        repositoryId,
        request.query
      );

      response.json({ success: true, data: page });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../contributors */
syncRouter.get(
  "/:organizationId/repositories/:repositoryId/contributors",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParamsSchema,
        request.params
      );

      const page = await listContributors(
        request,
        organizationId,
        repositoryId,
        request.query
      );

      response.json({ success: true, data: page });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../activity */
syncRouter.get(
  "/:organizationId/repositories/:repositoryId/activity",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParamsSchema,
        request.params
      );

      const page = await listActivity(
        request,
        organizationId,
        repositoryId,
        request.query
      );

      response.json({ success: true, data: page });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../metrics */
syncRouter.get(
  "/:organizationId/repositories/:repositoryId/metrics",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParamsSchema,
        request.params
      );

      const metrics = await getMetrics(
        request,
        organizationId,
        repositoryId,
        request.query
      );

      response.json({ success: true, data: metrics });
    } catch (error) {
      next(error);
    }
  }
);

export { syncRouter };
