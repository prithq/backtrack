import { Router } from "express";
import { z } from "zod";
import { env } from "@backtrack/config";
import { idSchema } from "@backtrack/shared";
import { requireMembership, requireRole } from "../auth/workspace.js";
import { ApiError } from "../errors.js";
import { parseInput } from "../http/validate.js";
import { maintenance } from "../intelligence/semantic.js";
import { requireAuth, getAuthContext } from "../middleware/auth.middleware.js";

export const semantic = Router();
const path = "/:organizationId/repositories/:repositoryId/relationships";
const scope = z.object({ organizationId: idSchema, repositoryId: idSchema });
const command = z.union([z.strictObject({ action: z.enum(["analyze", "classify"]) }),
  z.strictObject({ action: z.enum(["confirm","reject","dismiss"]), id: z.string().regex(/^[a-f0-9]{64}$/) })]);

semantic.get(path, requireAuth, async (req,res) => {
  const target = parseInput(scope,req.params);
  const member = await requireMembership(getAuthContext(req).user.id, target.organizationId);
  const canReview = member.roles.some(role => role === "owner" || role === "admin");
  res.set("Cache-Control","no-store").json({ success: true, data: { ...await maintenance(target, req.query.budget === "1" ? "budget" : "read"), canReview } });
});
semantic.post(path, requireAuth, async (req,res) => {
  if (req.headers.origin && req.headers.origin !== env.CORS_ORIGIN)
    throw new ApiError(403,"FORBIDDEN","Unexpected request origin.");
  const target = parseInput(scope,req.params);
  const user = getAuthContext(req).user.id;
  const member = await requireRole(user,target.organizationId,["owner","admin"]);
  const input = parseInput(command,req.body);
  const data = await maintenance(target, "id" in input ? { ...input, reviewerId: user } : input.action, member.memberId);
  if (!("pairs" in data) || !data.pairs) throw new ApiError(409,"TARGET_UNAVAILABLE","Analysis unavailable.");
  res.set("Cache-Control","no-store").json({ success: true, data: { ...data, canReview: true } });
});

const gatePath = "/:organizationId/repositories/:repositoryId/gate";
const gateCommand = z.union([
  z.strictObject({
    gate: z.literal("review"),
    id: z.string().regex(/^[a-f0-9]{64}$/),
    feedback: z.enum(["accept", "disagree", "dismiss"])
  }),
  z.strictObject({ gate: z.literal("assess") }),
  z.strictObject({ gate: z.literal("profile"), requireEnvironment: z.boolean() })
]);
semantic.get(gatePath, requireAuth, async (req, res) => {
  const target = parseInput(scope, req.params);
  const member = await requireMembership(getAuthContext(req).user.id, target.organizationId);
  const canReview = member.roles.some((role) => role === "owner" || role === "admin");
  const data = await maintenance(target, { gate: "inspect" });
  res.set("Cache-Control", "no-store").json({ success: true, data: { ...data, canReview } });
});
semantic.post(gatePath, requireAuth, async (req, res) => {
  if (req.headers.origin && req.headers.origin !== env.CORS_ORIGIN)
    throw new ApiError(403, "FORBIDDEN", "Unexpected request origin.");
  const target = parseInput(scope, req.params);
  const member = await requireRole(getAuthContext(req).user.id, target.organizationId, [
    "owner",
    "admin"
  ]);
  const command = parseInput(gateCommand, req.body);
  const data = await maintenance(
    target,
    command.gate === "review" ? { ...command, reviewerId: getAuthContext(req).user.id } : command,
    member.memberId
  );
  if (!("rows" in data) || !data.rows) throw new ApiError(409, "TARGET_UNAVAILABLE", "Assessment unavailable.");
  res.set("Cache-Control", "no-store").json({ success: true, data: { ...data, canReview: true } });
});
