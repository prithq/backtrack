import { env } from "@backtrack/config";
import { dailyAnalysisUsage, lockWorkspace, prisma, reservationTokens } from "@backtrack/database";
import { communicationPlan, resolveWriting } from "@backtrack/database/communication";
import { replayWriting, type CommunicationTarget } from "@backtrack/intelligence";
import { parseMemberRoles } from "../auth/workspace.js";
import { ApiError } from "../errors.js";
import { load } from "./semantic.js";

export function communication(
  organizationId: string,
  repositoryId: string | undefined,
  target: CommunicationTarget,
  admitMember?: string
) {
  return prisma.$transaction(async (tx) => {
    if (admitMember) {
      const [member] = await tx.$queryRaw<
        { role: string }[]
      >`SELECT role FROM member WHERE id = ${admitMember} AND "organizationId" = ${organizationId} FOR SHARE`;
      if (!member || !parseMemberRoles(member.role).some((role) => role === "owner" || role === "admin"))
        throw new ApiError(403, "FORBIDDEN", "Administrator access required.");
    }
    await lockWorkspace(tx, organizationId);
    const plan = await communicationPlan(tx, organizationId, repositoryId, target);
    if (plan.state !== "available") return plan;
    const { scope, job, intents } = plan;
    const totals = await dailyAnalysisUsage(tx, organizationId);
    const fits =
      totals._count < env.AI_DAILY_REQUESTS &&
      (totals._sum.chargedTokens ?? 0) + reservationTokens("generate") <= env.AI_DAILY_TOKENS;
    const [entry] = await load(tx, scope, [job], !!admitMember && fits);
    const { row, stale, eligible } = entry;
    // Roll back retirement, replacement and outbox together if the selected
    // evidence changed while checking the ledger.
    if (admitMember && fits && row?.status === "PENDING" && !(await resolveWriting(tx, row)))
      throw new ApiError(409, "CONFLICT", "Evidence changed. Refresh before generating.");
    const prior =
      !row &&
      (await tx.analysis.findFirst({
        where: { ...scope, source: job.data.source, status: { in: ["SUCCEEDED", "STALE"] } },
        select: { id: true }
      }));
    const base = {
      snapshot: job.snapshot,
      intents,
      eligible: eligible && fits,
      replacement: entry.replacement && eligible,
      recoverable: eligible && !!row,
      checkedAt: new Date()
    };
    if (stale || prior) return { ...base, state: "stale", budgetBlocked: !fits };
    if (!row) return { ...base, state: fits ? "idle" : "budget" };
    if (row.status === "SUCCEEDED") {
      try {
        const output = replayWriting(job.snapshot, row.finding);
        return {
          ...base,
          state: output.abstained ? "abstained" : "complete",
          output,
          provenance: {
            execution: row.id,
            generatedAt: row.completedAt,
            model: row.model,
            provider: row.provider,
            compatibility: row.dedupeKey
          }
        };
      } catch {
        return { ...base, state: "invalid" };
      }
    }
    return {
      ...base,
      state: row.failure === "unknown" ? "uncertain" : (row.failure ?? row.status.toLowerCase())
    };
  });
}
