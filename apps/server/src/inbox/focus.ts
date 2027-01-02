import { z } from "zod";
import type { Prisma } from "@backtrack/database";
import { prisma, type AccessTransaction } from "../repository-access.js";
import { idSchema, type FocusView, type FocusSessionView, type Disposition } from "@backtrack/shared";
import { ApiError } from "../errors.js";
import { requireMembership } from "../auth/workspace.js";
import { careRepository, readCare } from "./care.js";
import { deferUntil, persistDeferral } from "./workflow.js";

export const focusScope = z.strictObject({ repositoryId: idSchema.optional() });
export const focusCommand = z.union([
  focusScope.extend({ action: z.literal("start"), previous: idSchema.nullable() }),
  focusScope.extend({
    action: z.enum(["review", "skip", "defer", "advance", "finish", "abandon"]),
    sessionId: idSchema,
    position: z.number().int().min(1).max(5)
  })
]);
const itemsSchema = z
  .array(
    z.object({
      id: idSchema,
      repositoryId: idSchema,
      revision: z.string(),
      result: z.enum(["reviewed", "skipped", "deferred", "unavailable"]).nullable()
    })
  )
  .min(1)
  .max(5);
type RecordRow = Prisma.FocusSessionGetPayload<object>;
type Tx = AccessTransaction;
type Reading = Awaited<ReturnType<typeof readCare>>;

async function describe(tx: Tx, row: RecordRow, reading: Reading, now: Date): Promise<FocusSessionView> {
  const items = itemsSchema.parse(row.items);
  const done: Record<Disposition, number> = { reviewed: 0, skipped: 0, deferred: 0, unavailable: 0 };
  for (const item of items) if (item.result) done[item.result]++;
  const position = items.findIndex((i) => !i.result);
  const current = items[position];
  let view: FocusSessionView["current"] = null;
  if (row.active && current) {
    const fact = reading.unique.get(current.id);
    const accessible = fact?.repository.id === current.repositoryId;
    const state = !accessible
      ? "unavailable"
      : fact.revision !== current.revision
        ? "changed"
        : "current";
    view = { position: position + 1, state };
    if (state === "current" && fact) {
      view.evidence = fact;
      const latest = await tx.maintenanceAction.findFirst({
        where: {
          organizationId: row.organizationId,
          repositoryId: current.repositoryId,
          targetIssueId: current.id
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { status: true, errorCode: true }
      });
      if (latest)
        view.action =
          latest.status === "SUCCEEDED"
            ? "succeeded"
            : latest.status !== "FAILED"
              ? "pending"
              : latest.errorCode === "GITHUB_OUTCOME_UNKNOWN"
                ? "uncertain"
                : "failed";
    }
  }
  return {
    id: row.id,
    repositoryId: row.repositoryId && await tx.repository.count({
      where: { id: row.repositoryId, organizationId: row.organizationId, ...careRepository }
    }) ? row.repositoryId : null,
    status: z.enum(["active", "completed", "finished", "abandoned"]).parse(row.status),
    targetMinutes: row.targetMinutes,
    elapsed: Math.max(
      0,
      Math.floor(((row.finishedAt ?? now).getTime() - row.startedAt.getTime()) / 1000)
    ),
    total: items.length,
    done,
    remaining: items.filter((i) => !i.result).length,
    successes: row.successes,
    current: view
  };
}

export async function focus(
  organizationId: string,
  userId: string,
  scope: string | undefined,
  command?: z.infer<typeof focusCommand>,
  clock: () => Date = () => new Date()
): Promise<FocusView> {
  const { memberId } = await requireMembership(userId, organizationId);
  return prisma.$transaction(
    async (tx) => {
      // A private lock also serializes the first start when there is no session to lock yet.
      if (command)
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${JSON.stringify([organizationId, userId])}, 19))`;
      const owner = { memberId, organizationId, userId };
      if (!(await tx.member.count({ where: { id: memberId, userId, organizationId } })))
        throw new ApiError(403, "FORBIDDEN", "Workspace membership required.");
      const now = clock();
      let row = await tx.focusSession.findFirst({
        where: owner,
        orderBy: [{ active: { sort: "desc", nulls: "last" } }, { startedAt: "desc" }, { id: "desc" }]
      });
      const requested = scope ?? null;
      let reading = await readCare(tx, organizationId, userId, requested, now);
      if (command?.action === "start" && !row?.active) {
        if (command.previous !== (row?.id ?? null))
          throw new ApiError(409, "STALE_STATE", "Refresh the plan.");
        if (reading.selected.length) {
          row = await tx.focusSession.create({
            data: {
              ...owner,
              repositoryId: requested,
              startedAt: now,
              items: reading.selected.map((i) => ({
                id: i.id,
                repositoryId: i.repository.id,
                revision: i.revision,
                result: null
              }))
            }
          });
        }
      }
      const sessionReading =
        row?.active && row.repositoryId !== requested
          ? await readCare(tx, organizationId, userId, row.repositoryId, now)
          : reading;
      if (command && command.action !== "start") {
        if (!row || command.sessionId !== row.id)
          throw new ApiError(404, "NOT_FOUND", "Session not found.");
        const view = await describe(tx, row, sessionReading, now);
        const current = view.current;
        if (current && command.position > current.position)
          throw new ApiError(409, "STALE_STATE", "Refresh the current task.");
        // Already processed positions and terminal sessions are immutable.
        if (current && command.position === current.position) {
          const items = itemsSchema.parse(row.items);
          const item = items[current.position - 1];
          let status: FocusSessionView["status"] = "active";
          if (command.action === "finish") status = "finished";
          else if (command.action === "abandon") status = "abandoned";
          else {
            if ((current.state !== "current") !== (command.action === "advance"))
              throw new ApiError(409, "STALE_STATE", "This task changed. Refresh the session.");
            if (command.action === "defer")
              await persistDeferral(
                tx,
                organizationId,
                userId,
                item.repositoryId,
                item.id,
                deferUntil({ until: "tomorrow" }, now)
              );
            item.result =
              command.action === "review"
                ? "reviewed"
                : command.action === "skip"
                  ? "skipped"
                  : command.action === "defer"
                    ? "deferred"
                    : "unavailable";
            if (items.every((i) => i.result)) status = "completed";
          }
          const terminal = status !== "active";
          const successes = terminal
            ? await tx.maintenanceAction.count({
                where: {
                  organizationId,
                  actorUserId: userId,
                  status: "SUCCEEDED",
                  createdAt: { gte: row.startedAt },
                  completedAt: { gte: row.startedAt, lte: now },
                  OR: items.map((i) => ({ repositoryId: i.repositoryId, targetIssueId: i.id }))
                }
              })
            : 0;
          row = await tx.focusSession.update({
            where: { id: row.id, ...owner, active: true },
            data: {
              items,
              status,
              active: terminal ? null : true,
              finishedAt: terminal ? now : null,
              successes
            }
          });
        }
      }
      if (command?.action === "defer")
        reading = await readCare(tx, organizationId, userId, requested, now);
      return {
        version: "focus/v1",
        checkedAt: now.toISOString(),
        previous: row?.id ?? null,
        ...reading.summary,
        session: row ? await describe(tx, row, sessionReading, now) : null
      };
    },
    { timeout: 10000 }
  );
}
