import { Router } from "express";
import { z } from "zod";

import { idSchema } from "@backtrack/shared";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  getIntelligenceMetadata,
  getRepositoryAttention,
  getRepositoryHealth,
  getWorkspaceAttention,
  getWorkspaceHealth
} from "../intelligence/service.js";

/**
 * Maintenance intelligence read API.
 *
 * Every route is workspace scoped and requires a session. Membership and
 * repository scoping are re-verified inside the service, never trusted from the
 * path alone.
 *
 * Response conventions match the rest of `/api/v1`:
 *   { success: true, data }
 *   { success: false, message, code }
 *
 * Empty and stale states are successful responses: a repository with no
 * snapshot is not a 404. Invalid query input is 400; unknown repositories are
 * 404; non-members are 403.
 */

const organizationParams = z.object({ organizationId: idSchema });
const repositoryParams = organizationParams.extend({ repositoryId: idSchema });

const intelligenceRouter = Router();

/**
 * GET /api/v1/workspaces/:organizationId/health
 * Latest score per repository plus a workspace summary. Two queries, no N+1.
 */
intelligenceRouter.get(
  "/:organizationId/health",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(organizationParams, request.params);
      const data = await getWorkspaceHealth(request, organizationId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/workspaces/:organizationId/attention?limit=50
 * Workspace attention ledger. The scan is bounded; the response reports it.
 */
intelligenceRouter.get(
  "/:organizationId/attention",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(organizationParams, request.params);
      const data = await getWorkspaceAttention(request, organizationId, request.query);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/workspaces/:organizationId/intelligence/metadata
 * Formula weights, thresholds, rule definitions, and ordering.
 */
intelligenceRouter.get(
  "/:organizationId/intelligence/metadata",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(organizationParams, request.params);
      const data = await getIntelligenceMetadata(request, organizationId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET .../repositories/:repositoryId/health?window=30d|90d|all&historyLimit=90
 * Latest assessment, explicit evidence, history, data quality, and warnings.
 */
intelligenceRouter.get(
  "/:organizationId/repositories/:repositoryId/health",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParams,
        request.params
      );
      const data = await getRepositoryHealth(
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

/**
 * GET .../repositories/:repositoryId/attention?limit=50
 * Repository attention ledger with reasons, severity, and matched rules.
 */
intelligenceRouter.get(
  "/:organizationId/repositories/:repositoryId/attention",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryParams,
        request.params
      );
      const data = await getRepositoryAttention(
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

export { intelligenceRouter };
