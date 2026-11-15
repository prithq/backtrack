import { Router } from "express";
import { fromNodeHeaders } from "better-auth/node";

import { auth } from "../auth/index.js";
import { ApiError } from "../errors.js";
import { getRouteParam, parseInput } from "../http/validate.js";
import { getAuthContext, requireAuth } from "../middleware/auth.middleware.js";
import { requireMembership } from "../auth/workspace.js";
import { idSchema, slugSchema } from "@backtrack/shared";
import { z } from "zod";

const createWorkspaceSchema = z.object({
  name: z.string().min(1).max(100),
  slug: slugSchema,
  logo: z.url().max(2048).optional()
});

const workspaceIdSchema = z.object({ organizationId: idSchema });

const workspaceRouter = Router();

/**
 * POST /api/v1/workspaces
 * Creates an organization through Better Auth's Organization plugin, which
 * also creates the caller's owner membership.
 */
workspaceRouter.post("/", requireAuth, async (request, response, next) => {
  try {
    const body = parseInput(createWorkspaceSchema, request.body);

    // Delegating to Better Auth keeps membership/role semantics authoritative.
    const organization = await auth.api.createOrganization({
      headers: fromNodeHeaders(request.headers),
      body: { name: body.name, slug: body.slug, logo: body.logo ?? null }
    });

    response.status(201).json({ success: true, data: organization });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/workspaces
 * Lists only the organizations the caller is a member of.
 */
workspaceRouter.get("/", requireAuth, async (request, response, next) => {
  try {
    const organizations = await auth.api.listOrganizations({
      headers: fromNodeHeaders(request.headers)
    });

    response.json({ success: true, data: organizations });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/workspaces/:organizationId
 * Returns organization details after verifying membership server-side.
 */
workspaceRouter.get("/:organizationId", requireAuth, async (request, response, next) => {
  try {
    const { organizationId } = parseInput(workspaceIdSchema, request.params);
    const context = getAuthContext(request);
    const membership = await requireMembership(context.user.id, organizationId);

    const organization = await auth.api.getOrganization({
      headers: fromNodeHeaders(request.headers),
      query: { organizationId }
    });

    if (!organization) {
      throw new ApiError(404, "NOT_FOUND", "Workspace not found");
    }

    response.json({
      success: true,
      data: {
        ...organization,
        memberRole: membership.role,
        memberRoles: membership.roles
      }
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/v1/workspaces/:organizationId/membership
 * Lightweight membership/role probe for the current user.
 */
workspaceRouter.get(
  "/:organizationId/membership",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(workspaceIdSchema, request.params);
      const context = getAuthContext(request);
      const membership = await requireMembership(context.user.id, organizationId);

      response.json({
        success: true,
        data: {
          organizationId: membership.organizationId,
          memberId: membership.memberId,
          role: membership.role,
          roles: membership.roles
        }
      });
    } catch (error) {
      next(error);
    }
  }
);

export { workspaceRouter };
