import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { fingerprint, type Provider } from "./core.js";
import {
  communicationVersion,
  writingTask,
  type Priority,
  type Snapshot,
  type ReplyIntent
} from "./communication.js";
import type { Scope } from "./semantic.js";

// Offline structured captures only. No untrusted title or description becomes reply text.
const replyCopy: Record<ReplyIntent, string> = {
  information: "Thanks for the contribution. Could you add a little more detail about ",
  reproduction:
    "Thanks for reporting this. Could you share the steps and inputs needed to reproduce the issue?",
  behavior: "Could you describe the behavior you expected and how it differs from what happens now?",
  related: "Could you compare this with the possibly related contribution ",
  testing: "Thanks for the proposed changes. Could you share which checks you ran and what they showed?",
  acknowledge:
    "Thanks for contributing. The next step is to check the proposed change against the project’s needs.",
  "follow-up": "Thanks for your patience. Is there any new context that would help with review?"
};
function capture({ section, evidence: e }: Priority, intent?: ReplyIntent) {
  const other = e.relation;
  const missing = e.missing.join(", ");
  if (intent) {
    if (intent === "information") return replyCopy.information + missing + "?";
    if (intent === "related")
      return replyCopy.related + "#" + other!.other + " and point out any differences?";
    if (intent === "follow-up" && e.conflict)
      return "Could you clarify when the issue reproduces and when it doesn’t? The description includes conflicting reproduction statements.";
    if (intent === "behavior" && e.missing.includes("outcome"))
      return "Could you describe the outcome you’d like and give an example of how you would use it?";
    if (intent === "acknowledge" && e.kind === "issue")
      return "Thanks for opening this issue. A useful next step is to review the description together and agree on the intended outcome.";
    return replyCopy[intent];
  }
  switch (section) {
    case "review":
      return "Check whether this pull request has a reviewer and what would unblock feedback.";
    case "waiting":
      return "Check who can take the first look at this unassigned issue.";
    case "clarify":
      return "Ask for details about " + missing + " before triage.";
    case "investigate":
      return "Check the conflicting reproduction statements before drawing a conclusion.";
    case "related":
      return (
        (other!.confirmed ? "Review the confirmed " : "Investigate a possible ") +
        (other!.outcome === "duplicate" ? "duplicate of " : "connection to ") +
        "#" +
        other!.other +
        ". Compare the reported scope."
      );
    default:
      throw Error("Invalid section");
  }
}
const output = z.strictObject({
  version: z.literal(writingTask),
  identity: z.string().length(64),
  intent: z.string().max(20),
  limitation: z.literal("Synthetic snapshot only. Verify before acting."),
  abstained: z.boolean(),
  items: z
    .array(
      z.strictObject({
        ref: z.string().length(64),
        section: z.string().max(20),
        text: z.string().min(1).max(360)
      })
    )
    .max(6)
});
export type Writing = z.infer<typeof output>;
function recording(snapshot: Snapshot): Writing {
  const intent = snapshot.target.kind === "reply" ? snapshot.target.intent : undefined;
  return {
    version: writingTask,
    identity: snapshot.identity,
    intent: intent ?? snapshot.target.kind,
    limitation: "Synthetic snapshot only. Verify before acting.",
    abstained: !snapshot.priorities.length,
    items: snapshot.priorities.map((p) => ({ ref: p.ref, section: p.section, text: capture(p, intent) }))
  };
}

// Validate every field against the server's plan, including order and reference ownership.
// Only approved synthetic captures are eligible. Counts never cross the generation boundary.
export function replayWriting(snapshot: Snapshot, raw: unknown) {
  const result = output.parse(raw);
  const expected = recording(snapshot);
  if (result.abstained) expected.items = [];
  if (
    !isDeepStrictEqual({ ...expected, abstained: result.abstained }, result) ||
    (!result.abstained && !result.items.length)
  )
    throw Error("Unsupported communication");
  return result;
}

export const communicationPrefix = "maintenance/writing/";
export function writingJob(scope: Scope, snapshot: Snapshot) {
  const target = snapshot.target;
  const source =
    communicationPrefix +
    (target.kind === "reply" ? "reply/" + target.number + "/" + target.intent : target.kind);
  const data = {
    organizationId: scope.organizationId,
    repositoryId: scope.repositoryId,
    source,
    revision: 1,
    operation: "generate" as const,
    provider: "fake" as const,
    model: "synthetic-writing-v2",
    fingerprint: snapshot.identity,
    analyzerVersion: communicationVersion,
    promptVersion: writingTask,
    operatingMode: "fake",
    configurationRevision: 0,
    embeddingSpace: null,
    dimensions: null
  };
  const text = JSON.stringify({
    task: writingTask,
    identity: snapshot.identity,
    target,
    evidence: snapshot.priorities.map(({ section, ref, evidence: e }) => ({
      section,
      ref,
      resource: [e.repositoryId, e.kind, e.number, e.revision],
      missing: e.missing,
      other: e.relation?.other,
      confirmed: e.relation?.confirmed,
      relationship: e.relation?.outcome,
      reason: e.reason,
      conflict: e.conflict
    }))
  });
  const provider: Provider = {
    name: "fake",
    models: { generate: data.model },
    async invoke(request, signal) {
      signal.throwIfAborted();
      if (request.operation !== "generate" || request.text !== text || request.source !== source + "@1")
        throw Error("Wrong evidence");
      const value = recording(snapshot);
      return {
        value,
        usage: { input: Math.ceil(text.length / 4), output: Math.ceil(JSON.stringify(value).length / 4) }
      };
    }
  };
  return { data: { ...data, dedupeKey: fingerprint(JSON.stringify(data)) }, text, provider, snapshot };
}
