import { Router } from "express";

import { requireAuth } from "../middleware/auth.middleware.js";
import {
  getOperationalStatus,
  recoverAction,
  recoverNotification
} from "../operations/service.js";

const operationsRouter = Router();

operationsRouter.get(
  "/:organizationId/operations/status",
  requireAuth,
  async (request, response, next) => {
    try {
      const data = await getOperationalStatus(request, request.params.organizationId as string);
      response.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

operationsRouter.post(
  "/:organizationId/operations/actions/:actionId/recover",
  requireAuth,
  async (request, response, next) => {
    try {
      const data = await recoverAction({
        request,
        organizationId: request.params.organizationId as string,
        resourceId: request.params.actionId as string
      });
      response.status(202).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

operationsRouter.post(
  "/:organizationId/operations/notifications/:eventId/recover",
  requireAuth,
  async (request, response, next) => {
    try {
      const data = await recoverNotification({
        request,
        organizationId: request.params.organizationId as string,
        resourceId: request.params.eventId as string
      });
      response.status(202).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

export { operationsRouter };
