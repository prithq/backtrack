import { Router } from "express";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  dismissNotification,
  getNotificationPreferences,
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreference
} from "../notifications/service.js";
import {
  notificationParamsSchema,
  workspaceParamsSchema
} from "../notifications/schemas.js";

/**
 * In-app notification API.
 *
 * Every handler runs `requireAuth`; the service then verifies workspace
 * membership and scopes every query to the session user. The client never sends
 * a recipient id.
 */

const notificationsRouter = Router();

/** GET .../notifications?category=&state=&cursor=&limit= */
notificationsRouter.get(
  "/:organizationId/notifications",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        workspaceParamsSchema,
        request.params
      );
      const data = await listNotifications(request, organizationId, request.query);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../notifications/unread-count */
notificationsRouter.get(
  "/:organizationId/notifications/unread-count",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        workspaceParamsSchema,
        request.params
      );
      const data = await getUnreadNotificationCount(request, organizationId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** GET .../notifications/preferences */
notificationsRouter.get(
  "/:organizationId/notifications/preferences",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        workspaceParamsSchema,
        request.params
      );
      const data = await getNotificationPreferences(request, organizationId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** PATCH .../notifications/preferences */
notificationsRouter.patch(
  "/:organizationId/notifications/preferences",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        workspaceParamsSchema,
        request.params
      );
      const data = await updateNotificationPreference(
        request,
        organizationId,
        request.body
      );
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** POST .../notifications/read-all */
notificationsRouter.post(
  "/:organizationId/notifications/read-all",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId } = parseInput(
        workspaceParamsSchema,
        request.params
      );
      const data = await markAllNotificationsRead(request, organizationId);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** PATCH .../notifications/:notificationId/read */
notificationsRouter.patch(
  "/:organizationId/notifications/:notificationId/read",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, notificationId } = parseInput(
        notificationParamsSchema,
        request.params
      );
      const data = await markNotificationRead(
        request,
        organizationId,
        notificationId
      );
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

/** DELETE .../notifications/:notificationId */
notificationsRouter.delete(
  "/:organizationId/notifications/:notificationId",
  requireAuth,
  async (request, response, next) => {
    try {
      const { organizationId, notificationId } = parseInput(
        notificationParamsSchema,
        request.params
      );
      const data = await dismissNotification(
        request,
        organizationId,
        notificationId
      );
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

export { notificationsRouter };
