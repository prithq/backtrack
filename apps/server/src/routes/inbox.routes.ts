import { Router } from "express";

import { parseInput } from "../http/validate.js";
import { getAuthContext, requireAuth } from "../middleware/auth.middleware.js";
import { inboxParamsSchema } from "../inbox/schemas.js";
import { focus, focusCommand, focusScope } from "../inbox/focus.js";
import { listInbox } from "../inbox/service.js";
import { getInboxSessionSummary } from "../inbox/session.js";
import {
  deferInboxItem,
  dismissInboxItem,
  restoreInboxItem
} from "../inbox/workflow.js";

/**
 * Maintenance inbox API.
 *
 * Every route requires a session and re-verifies workspace membership in the
 * service. The server owns ordering, eligibility, authorization and personal
 * workflow state; the client never supplies a priority or a workspace scope it
 * could widen.
 */
const inboxRouter = Router();

inboxRouter.route("/:organizationId/inbox/focus")
  .get(requireAuth, async (request, response) => {
    const { organizationId } = parseInput(inboxParamsSchema.pick({ organizationId: true }), request.params);
    const scope = parseInput(focusScope, request.query);
    const data = await focus(organizationId, getAuthContext(request).user.id, scope.repositoryId);
    response.set("Cache-Control", "private, no-store").json({ success: true, data });
  })
  .post(requireAuth, async (request, response) => {
    const { organizationId } = parseInput(inboxParamsSchema.pick({ organizationId: true }), request.params);
    const command = parseInput(focusCommand, request.body);
    const data = await focus(organizationId, getAuthContext(request).user.id, command.repositoryId, command);
    response.json({ success: true, data });
  });

/** GET /api/v1/workspaces/:organizationId/inbox?state=&kind=&severity=&limit=&cursor= */
inboxRouter.get(
  "/:organizationId/inbox",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        inboxParamsSchema.pick({ organizationId: true }),
        request.params
      );
      const data = await listInbox(request, organizationId, request.query);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * GET /api/v1/workspaces/:organizationId/inbox/session?since=ISO
 * Progress is derived from this member's persisted actions and decisions.
 */
inboxRouter.get(
  "/:organizationId/inbox/session",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        inboxParamsSchema.pick({ organizationId: true }),
        request.params
      );
      const data = await getInboxSessionSummary(request, organizationId, request.query);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

inboxRouter.post(
  "/:organizationId/inbox/items/:issueId/defer",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, issueId } = parseInput(
        inboxParamsSchema,
        request.params
      );
      const data = await deferInboxItem(request, organizationId, issueId, request.body);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

inboxRouter.post(
  "/:organizationId/inbox/items/:issueId/dismiss",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, issueId } = parseInput(
        inboxParamsSchema,
        request.params
      );
      const data = await dismissInboxItem(request, organizationId, issueId, request.body);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

inboxRouter.delete(
  "/:organizationId/inbox/items/:issueId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, issueId } = parseInput(
        inboxParamsSchema,
        request.params
      );
      const data = await restoreInboxItem(request, organizationId, issueId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

export { inboxRouter };
