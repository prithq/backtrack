import express, { Router } from "express";
import { env } from "@backtrack/config";
import { changeAI, idSchema } from "@backtrack/shared";
import { prisma, readAI, saveAI, SettingsError } from "@backtrack/database";
import { parseMemberRoles, requireMembership, requireRole } from "../auth/workspace.js";
import { ApiError } from "../errors.js";
import { parseInput } from "../http/validate.js";
import { requireAuth, getAuthContext } from "../middleware/auth.middleware.js";

export const workspaceAI = Router();
const path = "/:organizationId/ai";

workspaceAI.get(path, requireAuth, async (req, res) => {
  const id = parseInput(idSchema, req.params.organizationId);
  await requireMembership(getAuthContext(req).user.id, id);
  res.set("Cache-Control", "no-store").json({ success: true, data: await readAI(id) });
});

// Keep malformed JSON and parser errors (which may include a body) out of logs.
workspaceAI.put(path, requireAuth, (req, res, next) => {
  express.json({ limit: "16kb" })(req, res, error => {
    if (error) return next(new ApiError(400, "VALIDATION_ERROR", "Invalid settings body."));
    next();
  });
}, async (req, res) => {
  const user = getAuthContext(req).user.id;
  const id = parseInput(idSchema, req.params.organizationId);
  if (req.headers.origin && req.headers.origin !== env.CORS_ORIGIN)
    throw new ApiError(403, "FORBIDDEN", "Unexpected request origin.");
  const member = await requireRole(user, id, ["owner", "admin"]);
  const body = changeAI.safeParse(req.body);
  if (!body.success) throw new ApiError(400, "VALIDATION_ERROR", "Check model identifiers, keys and usage limits.");
  try {
    await prisma.$transaction(async tx => {
      const [current] = await tx.$queryRaw<{ role: string }[]>`
        SELECT role FROM member WHERE id = ${member.memberId} AND "userId" = ${user}
        AND "organizationId" = ${id} FOR SHARE`;
      if (!current || !parseMemberRoles(current.role).some(r => r === "admin" || r === "owner"))
        throw new ApiError(403, "FORBIDDEN", "Workspace administrator access required.");
      await saveAI(tx, id, body.data);
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof SettingsError) {
      const conflict = error.message.startsWith("Configuration changed");
      throw new ApiError(conflict ? 409 : 400, conflict ? "CONFLICT" : "VALIDATION_ERROR", error.message);
    }
    throw new ApiError(500, "INTERNAL_ERROR", "Unable to save AI settings.");
  }
  res.set("Cache-Control", "no-store").json({ success: true, data: await readAI(id) });
});
