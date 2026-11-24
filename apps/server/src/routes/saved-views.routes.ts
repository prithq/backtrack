import { Router } from "express";

import { parseInput } from "../http/validate.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  savedViewDefaultParamsSchema,
  savedViewParamsSchema
} from "../views/schemas.js";
import {
  clearSavedViewDefault,
  createSavedView,
  deleteSavedView,
  duplicateSavedView,
  getSavedView,
  listSavedViews,
  setSavedViewDefault,
  updateSavedView
} from "../views/service.js";

/**
 * Saved triage views API.
 *
 * All routes require a session and workspace membership. Personal views are
 * owner-only; workspace views are readable by members. Edit/delete is limited to
 * the owner or a workspace owner/admin for shared views.
 */

const savedViewsRouter = Router();

savedViewsRouter.get("/:organizationId/saved-views", requireAuth, async (req, res, next) => {
  try {
    const { organizationId } = parseInput(
      savedViewParamsSchema.pick({ organizationId: true }),
      req.params
    );
    const data = await listSavedViews(req, organizationId, req.query);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

savedViewsRouter.post("/:organizationId/saved-views", requireAuth, async (req, res, next) => {
  try {
    const { organizationId } = parseInput(
      savedViewParamsSchema.pick({ organizationId: true }),
      req.params
    );
    const data = await createSavedView(req, organizationId, req.body);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

savedViewsRouter.get(
  "/:organizationId/saved-views/:viewId",
  requireAuth,
  async (req, res, next) => {
    try {
      const { organizationId, viewId } = parseInput(
        savedViewParamsSchema,
        req.params
      );
      const data = await getSavedView(req, organizationId, viewId);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

savedViewsRouter.patch(
  "/:organizationId/saved-views/:viewId",
  requireAuth,
  async (req, res, next) => {
    try {
      const { organizationId, viewId } = parseInput(
        savedViewParamsSchema,
        req.params
      );
      const data = await updateSavedView(req, organizationId, viewId, req.body);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

savedViewsRouter.delete(
  "/:organizationId/saved-views/:viewId",
  requireAuth,
  async (req, res, next) => {
    try {
      const { organizationId, viewId } = parseInput(
        savedViewParamsSchema,
        req.params
      );
      await deleteSavedView(req, organizationId, viewId);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  }
);

savedViewsRouter.post(
  "/:organizationId/saved-views/:viewId/duplicate",
  requireAuth,
  async (req, res, next) => {
    try {
      const { organizationId, viewId } = parseInput(
        savedViewParamsSchema,
        req.params
      );
      const data = await duplicateSavedView(req, organizationId, viewId);
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

savedViewsRouter.put(
  "/:organizationId/saved-views/:viewId/default",
  requireAuth,
  async (req, res, next) => {
    try {
      const { organizationId, viewId } = parseInput(
        savedViewDefaultParamsSchema,
        req.params
      );
      const data = await setSavedViewDefault(req, organizationId, viewId);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
);

savedViewsRouter.delete(
  "/:organizationId/saved-views/:viewId/default",
  requireAuth,
  async (req, res, next) => {
    try {
      const { organizationId, viewId } = parseInput(
        savedViewDefaultParamsSchema,
        req.params
      );
      await clearSavedViewDefault(req, organizationId, viewId);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  }
);

export { savedViewsRouter };
