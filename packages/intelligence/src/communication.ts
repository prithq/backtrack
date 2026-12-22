import { z } from "zod";

import { ATTENTION_SEVERITY_RANK, computeAttention, type AttentionSeverity } from "@backtrack/shared";
import { fingerprint } from "./core.js";
import type { Assessment, Contribution, Criterion } from "./gate.js";
import type { Scope } from "./semantic.js";

export const communicationVersion = "maintenance-evidence/v1";
export const writingTask = "maintenance-writing/v2";
export const replyIntent = z.enum([
  "information",
  "reproduction",
  "related",
  "behavior",
  "testing",
  "acknowledge",
  "follow-up"
]);
export type ReplyIntent = z.infer<typeof replyIntent>;
export type CommunicationTarget =
  | { kind: "workspace" | "repository" }
  | { kind: "reply"; number: number; intent: ReplyIntent };
export type Relationship = {
  other: number;
  revision: number;
  kind: string;
  outcome: "duplicate" | "related";
  confirmed: boolean;
  key: string;
};
export type Evidence = Scope & {
  kind: Contribution["kind"];
  number: number;
  revision: number;
  title: string;
  digest: string;
  assessmentKey: string | null;
  feedback: string | null;
  missing: Criterion[];
  conflict: boolean;
  relation: Relationship | null;
  severity: AttentionSeverity | null;
  reason: string | null;
};
export type ProjectEvidence = Scope & { requireEnvironment: boolean; items: Evidence[] };
export type Section = "review" | "waiting" | "clarify" | "investigate" | "related" | "acknowledge";
export type Priority = { section: Section; evidence: Evidence; ref: string };

// Fixed clock and lifecycle facts belong exclusively to the synthetic development set.
export function sampleEvidence(
  scope: Scope,
  source: Contribution,
  assessment: Assessment | null,
  assessmentKey: string | null,
  feedback: string | null,
  relation: Relationship | null,
  lifecycle?: { state: "unassigned" | "ready"; created: string }
): Evidence {
  const { kind, number, revision, title } = source;
  const repositoryId = scope.repositoryId;
  const item = {
    id: String(number),
    number,
    title,
    htmlUrl: "",
    state: "OPEN",
    labels: [],
    remoteCreatedAt: new Date(lifecycle?.created ?? 0)
  };
  const [attention] = computeAttention({
    repositories: new Map([
      [repositoryId, { id: repositoryId, name: "fixture-repo", fullName: "fixture-org/fixture-repo" }]
    ]),
    now: new Date("2026-01-22T00:00:00Z"),
    pulls:
      lifecycle?.state === "ready" && kind === "pull"
        ? [{ repositoryId, pull: { ...item, draft: false } }]
        : [],
    issues:
      lifecycle?.state === "unassigned" && kind === "issue"
        ? [{ repositoryId, issue: { ...item, assignees: [], remoteUpdatedAt: item.remoteCreatedAt } }]
        : []
  });
  const usable =
    assessment && !assessment.abstained && feedback !== "disagree" && feedback !== "dismiss"
      ? assessment
      : null;
  return {
    organizationId: scope.organizationId,
    repositoryId,
    kind,
    number,
    revision,
    title,
    digest: fingerprint(JSON.stringify(source)),
    assessmentKey,
    feedback,
    missing: usable?.missing ?? [],
    conflict: usable?.criteria.some((c) => c.state === "contradictory") ?? false,
    relation,
    severity: attention?.severity ?? null,
    reason: attention?.reason.message ?? null
  };
}

export function supportedIntents(e: Evidence): ReplyIntent[] {
  const intents: ReplyIntent[] = ["acknowledge"];
  if (e.missing.length) intents.push("information");
  if (e.missing.includes("steps")) intents.push("reproduction");
  if (e.missing.includes("outcome") || e.missing.includes("expected")) intents.push("behavior");
  if (e.kind === "pull" && e.missing.includes("testing")) intents.push("testing");
  if (e.relation) intents.push("related");
  if (e.conflict || e.reason) intents.push("follow-up");
  return intents;
}

export function snapshot(
  organizationId: string,
  projects: ProjectEvidence[],
  target: CommunicationTarget,
  truncated = false
) {
  if (projects.length > 3 || (target.kind !== "workspace" && projects.length > 1))
    throw Error("Invalid scope");
  const sorted = projects.slice().sort((a, b) => a.repositoryId.localeCompare(b.repositoryId));
  const all = sorted.flatMap((p) => {
    if (
      p.organizationId !== organizationId ||
      p.items.length > 9 ||
      p.items.some((e) => e.organizationId !== organizationId || e.repositoryId !== p.repositoryId)
    )
      throw Error("Wrong scope");
    return p.items.slice().sort((a, b) => a.number - b.number);
  });
  const items = target.kind === "reply" ? all.filter((i) => i.number === target.number) : all;
  const counts = {
    projects: sorted.length,
    contributions: items.length,
    assessed: items.filter((e) => e.assessmentKey).length,
    attention: items.filter((e) => e.severity).length,
    clarification: items.filter((e) => e.missing.length).length
  };
  const choices: Priority[] = [];
  function add(section: Section, evidence: Evidence) {
    choices.push({ section, evidence, ref: fingerprint(JSON.stringify([section, evidence])) });
  }
  const rank = (e: Evidence) => (e.severity ? ATTENTION_SEVERITY_RANK[e.severity] : 3);
  for (const e of items.slice().sort((a, b) => rank(a) - rank(b))) {
    if (target.kind === "reply") {
      if (supportedIntents(e).includes(target.intent))
        add(
          target.intent === "related"
            ? "related"
            : target.intent === "follow-up"
              ? "investigate"
              : target.intent === "acknowledge"
                ? "acknowledge"
                : "clarify",
          e
        );
      continue;
    }
    if (e.severity) add(e.kind === "pull" ? "review" : "waiting", e);
    if (e.conflict) add("investigate", e);
    if (
      e.relation &&
      !choices.some((c) => c.section === "related" && c.evidence.relation?.key === e.relation?.key)
    )
      add("related", e);
    if (e.missing.length) add("clarify", e);
  }
  // Preserve attention order. Include a representative of each remaining section before repeats.
  const selected = choices.filter(
    (entry, i) => choices.findIndex((c) => c.section === entry.section) === i
  );
  const priorities = [...selected, ...choices.filter((c) => !selected.includes(c))]
    .slice(0, 6)
    .sort((a, b) => rank(a.evidence) - rank(b.evidence));
  const profiles = sorted.map((p) => [p.repositoryId, p.requireEnvironment]);
  const partial =
    truncated ||
    counts.assessed < items.length ||
    choices.length > priorities.length ||
    items.some((i) => !i.relation);
  const identity = fingerprint(
    JSON.stringify([communicationVersion, organizationId, profiles, target, items, partial, truncated])
  );
  return {
    version: communicationVersion,
    organizationId,
    target,
    identity,
    counts,
    partial,
    truncated,
    priorities
  };
}
export type Snapshot = ReturnType<typeof snapshot>;
