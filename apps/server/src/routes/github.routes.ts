import { Router } from "express";
import { z } from "zod";

import { idSchema } from "@backtrack/shared";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  completeInstallationCallback,
  createInstallationStart,
  disconnectInstallation,
  listInstallations
} from "../github/installations.js";
import { getInstallationReconciliation } from "../github/reconciliation-report.js";
import { syncInstallationRepositories } from "../github/repositories.js";

const callbackSchema = z.object({
  setup_action: z.string().optional(),
  installation_id: z.coerce.number().int().positive().optional(),
  state: z.string().min(1).max(512)
});

const organizationIdSchema = z.object({ organizationId: idSchema });
const installationIdSchema = z.object({
  organizationId: idSchema,
  installationId: idSchema
});

/**
 * Workspace-scoped GitHub App endpoints (mounted at /api/v1/workspaces).
 */
const workspaceGithubRouter = Router();

/**
 * POST /api/v1/workspaces/:organizationId/github/installations/start
 * Returns the GitHub App install URL with a signed, single-use state token.
 * Owners and admins only.
 */
workspaceGithubRouter.post(
  "/:organizationId/github/installations/start",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(organizationIdSchema, request.params);
      const result = await createInstallationStart(request, organizationId);

      response.status(201).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/workspaces/:organizationId/github/installations
 * Lists installations for a workspace. Any member may read.
 */
workspaceGithubRouter.get(
  "/:organizationId/github/installations",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(organizationIdSchema, request.params);
      const installations = await listInstallations(request, organizationId);

      response.json({ success: true, data: installations });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * DELETE /api/v1/workspaces/:organizationId/github/installations/:installationId
 * Removes the installation link and its repositories (cascade). Owners/admins.
 */
workspaceGithubRouter.delete(
  "/:organizationId/github/installations/:installationId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, installationId } = parseInput(
        installationIdSchema,
        request.params
      );

      await disconnectInstallation(request, organizationId, installationId);

      response.status(204).end();
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/workspaces/:organizationId/github/installations/:installationId/reconciliation
 * Read-only report of stale metadata, unavailable repositories, and incomplete
 * initial synchronization. Any member may read; no repository row is changed.
 */
workspaceGithubRouter.get(
  "/:organizationId/github/installations/:installationId/reconciliation",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, installationId } = parseInput(
        installationIdSchema,
        request.params
      );
      const report = await getInstallationReconciliation(
        request,
        organizationId,
        installationId
      );

      response.json({ success: true, data: report });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * POST /api/v1/workspaces/:organizationId/github/installations/:installationId/reconcile
 * Reconciles stored repository metadata with GitHub. Owners/admins only.
 * Missing repositories are deactivated and marked REMOVED; history is kept.
 */
workspaceGithubRouter.post(
  "/:organizationId/github/installations/:installationId/reconcile",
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
 * GitHub redirects here after a setup. Mounted at /api/v1 (not workspace
 * scoped) because the callback URL is registered on GitHub itself.
 *
 * Public by design: the redirect is a top-level navigation that may not carry
 * our session cookie. Authorization comes from the signed state token, which is
 * bound to the initiating user + organization and consumed exactly once.
 */
const githubCallbackRouter = Router();

githubCallbackRouter.get(
  "/github/installations/callback",
  async (request, response, next) => {
    try {
      const query = parseInput(callbackSchema, request.query);

      const installation = await completeInstallationCallback({
        state: query.state,
        installationId: query.installation_id ?? null,
        setupAction: query.setup_action ?? null
      });

      response.json({ success: true, data: installation });
    } catch (error) {
      next(error);
    }
  }
);

export { workspaceGithubRouter, githubCallbackRouter };
