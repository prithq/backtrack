import { z } from "zod";
import type { decisionResult } from "./decision.js";

export const gateVersion = "readiness/v1";
export const gateProfile = z.strictObject({
  version: z.literal("profile/v1"), requireEnvironment: z.boolean()
});
export type GateProfile = z.infer<typeof gateProfile>;
export type Contribution = {
  kind: "issue" | "pull"; number: number; revision: number;
  title: string; body: string | null; label: string;
};
export const requirements = {
  bug: ["observed", "expected", "steps"],
  feature: ["problem", "outcome"],
  documentation: ["change"],
  maintenance: ["purpose", "change"],
  unknown: [],
  pull: ["purpose", "change", "testing"]
} as const;
export type Intent = Exclude<keyof typeof requirements,"pull">;
export type Criterion = typeof requirements[keyof typeof requirements][number] | "environment" | "context";
export type Finding = {
  criterion: Criterion;
  state: "satisfied" | "partial" | "missing" | "contradictory" | "not applicable" | "unavailable";
  references: string[];
};
export type Assessment = {
  version: typeof gateVersion; profile: GateProfile; source: Contribution;
  intent: Intent; criteria: Finding[]; missing: Criterion[];
  outcome: "Ready for triage" | "Needs clarification" | "Needs maintainer judgment" | "Insufficient evidence";
  next: string; abstained: boolean; coverage: "partial" | "complete";
  decision: ReturnType<typeof decisionResult> | null;
};
