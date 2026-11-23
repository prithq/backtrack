import { Router } from "express";
import { z } from "zod";

import { idSchema } from "@backtrack/shared";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  getRepository,
  listRepositories,
  setRepositoryActive,
  syncInstallationRepositories
} from "../github/repositories.js";

const organizationIdSchema = z.object({ organizationId: idSchema });
const repositoryIdSchema = z.object({
  organizationId: idSchema,
  repositoryId: idSchema
});
const installationIdSchema = z.object({
  organizationId: idSchema,
  installationId: idSchema
});
const activationSchema = z.object({ isActive: z.boolean() });

const repositoryRouter = Router();

/**
 * GET /api/v1/workspaces/:organizationId/repositories
 * Lists repositories for the workspace. Any member may read.
 */
repositoryRouter.get(
  "/:organizationId/repositories",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(organizationIdSchema, request.params);
      const repositories = await listRepositories(request, organizationId);

      response.json({ success: true, data: repositories });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/workspaces/:organizationId/repositories/:repositoryId
 * Returns one repository, constrained to the workspace.
 */
repositoryRouter.get(
  "/:organizationId/repositories/:repositoryId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryIdSchema,
        request.params
      );
      const repository = await getRepository(request, organizationId, repositoryId);

      response.json({ success: true, data: repository });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/workspaces/:organizationId/github/installations/:installationId/sync
 * Reconciles repository metadata from GitHub. Owners/admins only.
 *
 * Retained for compatibility; `/github/installations/:installationId/reconcile`
 * is the clearer route and calls the same service.
 */
repositoryRouter.post(
  "/:organizationId/github/installations/:installationId/sync",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, installationId } = parseInput(
        installationIdSchema,
        request.params
      );
      const result = await syncInstallationRepositories(
        request,
        organizationId,
        installationId
      );

      response.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * PATCH /api/v1/workspaces/:organizationId/repositories/:repositoryId
 * Explicitly activate/deactivate a repository. Owners/admins only.
 */
repositoryRouter.patch(
  "/:organizationId/repositories/:repositoryId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, repositoryId } = parseInput(
        repositoryIdSchema,
        request.params
      );
      const { isActive } = parseInput(activationSchema, request.body);

      const repository = await setRepositoryActive(
        request,
        organizationId,
        repositoryId,
        isActive
      );

      response.json({ success: true, data: repository });
    } catch (error) {
      next(error);
    }
  }
);

export { repositoryRouter };
