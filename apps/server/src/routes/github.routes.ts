import { env } from "@backtrack/config";
import { ApiError } from "../errors.js";
import { Router, type RequestHandler } from "express";
import { z } from "zod";

import { idSchema } from "@backtrack/shared";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  beginInstallationAuthorization,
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
 * Returns the GitHub App install URL with a opaque, single-use state token.
 * Owners and admins only.
 */
workspaceGithubRouter.post(
  "/:organizationId/github/installations/start",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(organizationIdSchema, request.params);
      const { installationId } = parseInput(z.strictObject({ installationId: idSchema.optional() }), request.body ?? {});
      const result = await createInstallationStart(request, organizationId, installationId);
      response.set("Cache-Control", "no-store");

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

const githubCallbackRouter = Router();
const callbackSession: RequestHandler = (request, response, next) => {
  response.set("Cache-Control", "no-store");
  return requireAuth(request, response, (error) => {
    if (!error) return next();
    if (request.accepts(["json", "html"]) === "html") return response.redirect(303, resultUrl("identity"));
    return next(error);
  });
};
const resultUrl = (status: string) => new URL("/installation-result/" + status, env.FRONTEND_URL).href;

githubCallbackRouter.get("/github/installations/callback", (request, response, next) => {
  response.set("Cache-Control", "no-store");
  const query = callbackSchema.safeParse(request.query);
  if (!query.success || !query.data.installation_id || query.data.setup_action === "request") {
    if (request.accepts(["json", "html"]) === "html") return response.redirect(303, resultUrl("expired"));
    return next(new ApiError(400, "VALIDATION_ERROR", "Invalid or incomplete GitHub setup. Start again from settings."));
  }
  next();
}, callbackSession, async (request, response) => {
  const query = parseInput(callbackSchema, request.query);
  try {
    const result = await beginInstallationAuthorization(request, query.state, query.installation_id!);
    response.redirect(303, result.installUrl);
  } catch (error) {
    response.redirect(303, resultUrl(failureStatus(error)));
  }
});

function failureStatus(error: unknown) {
  if (!(error instanceof ApiError)) return "unavailable";
  if (error.status === 400) return "expired";
  if (error.status === 403 || error.status === 409) return "denied";
  return "unavailable";
}

githubCallbackRouter.get("/github/installations/authorize", callbackSession, async (request, response) => {
  response.set("Cache-Control", "no-store");
  const query = z.strictObject({
    state: z.string().min(1).max(512), code: z.string().min(1).max(512)
  }).safeParse(request.query);
  if (!query.success) return response.redirect(303, resultUrl("expired"));
  try {
    await completeInstallationCallback(request, query.data.state, query.data.code);
    response.redirect(303, resultUrl("connected"));
  } catch (error) {
    response.redirect(303, resultUrl(failureStatus(error)));
  }
});

export { workspaceGithubRouter, githubCallbackRouter };
