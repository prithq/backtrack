import { assessQuality } from "./evidence/quality.js";
import { z } from "zod";
import type { decisionResult } from "./decision.js";

export const gateVersion = "readiness/v4";
export const gateProfile = z.strictObject({
  version: z.literal("profile/v1"),
  requireEnvironment: z.boolean()
});
export type GateProfile = z.infer<typeof gateProfile>;
export type Contribution = {
  kind: "issue" | "pull";
  number: number;
  revision: number;
  title: string;
  body: string | null;
  label: string;
};
export const requirements = {
  bug: ["observed", "expected", "steps"],
  feature: ["problem", "outcome"],
  documentation: ["change"],
  maintenance: ["purpose", "change"],
  unknown: [],
  pull: ["purpose", "change", "testing"]
} as const;
export type Intent = Exclude<keyof typeof requirements, "pull">;
export type Criterion =
  | (typeof requirements)[keyof typeof requirements][number]
  | "environment"
  | "context";
export type Finding = {
  criterion: Criterion;
  state: "satisfied" | "partial" | "missing" | "contradictory" | "not applicable" | "unavailable";
  references: string[];
};
export type Assessment = {
  version: typeof gateVersion;
  profile: GateProfile;
  source: Contribution;
  stage10Findings: string[];
  intent: Intent;
  criteria: Finding[];
  missing: Criterion[];
  outcome:
    | "Ready for triage"
    | "Needs clarification"
    | "Needs maintainer judgment"
    | "Insufficient evidence";
  next: string;
  abstained: boolean;
  coverage: "partial" | "complete";
  decision: ReturnType<typeof decisionResult> | null;
};

const headings: Record<Criterion, RegExp> = {
  observed: /^(observed|actual)( behavior| result)?$/i,
  expected: /^expected( behavior| result)?$/i,
  steps: /^(steps( to reproduce)?|reproduction|repro)$/i,
  environment: /^(environment|platform)$/i,
  problem: /^(problem|motivation|use case)$/i,
  outcome: /^(desired outcome|proposal|outcome)$/i,
  change: /^(changes?|summary|correction)$/i,
  testing: /^(tests?|testing|verification)$/i,
  purpose: /^(purpose|why|motivation)$/i,
  context: /^(context|linked issue)$/i
};

// Boundary detection is independent of the criterion vocabulary. In particular,
// unknown labels must interrupt a procedure even when they contain punctuation.
function sectionField(line: string) {
  const markdown = /^\s*#{1,6}(?!\d)(.+)$/.exec(line);
  const text = (markdown?.[1] ?? line).trim().replace(/^(?:[-+*]|\d+[.)])\s+/, "");
  const colon = text.indexOf(":");
  const name = (colon < 0 ? text : text.slice(0, colon))
    .replace(/\s+#+$/, "")
    .replace(/^[*_]+|[*_]+$/g, "")
    .trim();
  let value = colon < 0 ? "" : text.slice(colon + 1).trim();
  if (/^[*_]/.test(text)) value = value.replace(/^[*_]+/, "").trim();
  if (!markdown) {
    if (colon < 0 || !/^\p{L}/u.test(name) || /^(?:to reproduce|first|then|next|finally)$/i.test(name))
      return;
    // A scheme, drive, host:port or command argument can also contain a colon.
    if (
      /^[a-z][a-z\d+.-]*:\/\//i.test(text) ||
      (/^[a-z]$/i.test(name) && /^[\\/]/.test(value)) ||
      /^(?:localhost|[\w-]+(?:\.[\w-]+)+):\d+(?:\/|$)/i.test(text) ||
      httpRequest.test(instructionText(text)) ||
      // An imperative-looking field label is still a boundary. Protect
      // embedded tokens and explicit string/structured input instead of
      // letting an action verb alone override a colon followed by space.
      (value &&
        procedure(text) &&
        !/\s&\s|\s\([^)]*\)$/.test(name) &&
        (/^\S/.test(text.slice(colon + 1)) ||
          /^(?:type|enter|set|send|paste)\s/i.test(instructionText(text)) ||
          /["'\x60]/.test(name)))
    )
      return;
  }
  return { name, value };
}

// A populated inline fact can stand alone before an unsectioned list.
// Explicit sections retain ownership until another heading takes over.
function indexSections(lines: string[]) {
  let owner: "free" | "steps" | "other" = "free";
  return lines.map((line) => {
    const heading = sectionField(line);
    const name = heading?.name ?? "";
    const value = heading ? heading.value : line.trim();
    if (heading) {
      if (headings.steps.test(name)) owner = "steps";
      else if (
        line.trimStart().startsWith("#") ||
        !value ||
        owner !== "free" ||
        !(headings.observed.test(name) || headings.expected.test(name))
      )
        owner = "other";
    }
    const eligible = owner === "steps" || (owner === "free" && !heading);
    return { name, value, eligible, inSteps: owner === "steps" };
  });
}

function instructionText(value: string) {
  return value
    .trim()
    .replace(/^(?:[-*+]|\d+[.)])\s+/, "")
    .replace(/^(?:first|then|next|finally|to reproduce)(?:\s*[:,])?\s+/i, "")
    .replace(/^(?:please|i|we|just)\s+/i, "")
    .replace(/^[`$]+\s*/, "");
}

const operandAction =
  /^(go\s+to|curl|pnpm|npm|yarn|git|python3?|node|cargo|go|make|docker|npx|click|tap|press|select|open|navigate|visit|run|install|type|enter|send|upload|download|start|launch|load|create|enable|disable|set|use|call|execute|switch|choose|drag|drop|build|connect|paste)\s+(.+)$/i;

function substantiveOperand(value: string) {
  // Quoting can make punctuation a literal target. Markers remain missing
  // even when wrapped in template punctuation or Markdown.
  const literal = /^(["'\x60])(.+)\1[.!?]?$/.exec(value);
  const operand = (literal?.[2] ?? value).trim();
  if (!/[\p{L}\p{N}]/u.test(operand)) return !!literal && !!operand;
  const remaining = operand.replace(
    /(?<![\p{L}\p{N}])(?:todo|tbd|n\/a|unknown|none|unavailable|not\s+available|not\s+tested)(?![\p{L}\p{N}])/giu,
    ""
  );
  return /[\p{L}\p{N}]/u.test(remaining);
}

const httpRequest = /^(?:get|post|put|patch|delete|head)\s+(?:\/|https?:\/\/[^\s/]+)/i;

// A frequency claim describes the result of an attempt, not how to make it.
function procedure(value: string) {
  const instruction = instructionText(value);
  if (/^(?:refresh|reload|restart|save|submit|log in|sign in|reboot)\b/i.test(instruction)) return true;
  if (httpRequest.test(instruction)) return true;
  if (instruction.startsWith("./")) return substantiveOperand(instruction.slice(2));
  const action = operandAction.exec(instruction);
  return !!action && !/^go\s+to$/i.test(instruction) && substantiveOperand(action[2]);
}

// Compare absolute statements only when they describe the same explicit scope.
function conflictLines(lines: ReturnType<typeof indexSections>) {
  const claims = new Map<string, { polarity: string; ref: string }>();
  for (const [index, line] of lines.entries()) {
    if (!line.eligible) continue;
    // Only split at terminal punctuation, preserving dotted scope tokens.
    for (const sentence of line.value.split(/[.!?;](?=\s|$)/)) {
      const match = /^(?:it\s+)?(always|never)\s+reproduces(\s+(?:on|in|with|when|for)\s+.+)?$/.exec(
        sentence.trim().toLowerCase()
      );
      if (!match) continue;
      const scope = (match[2] ?? "").trim().replace(/\s+/g, " ");
      if (scope && /^(on|in|with|when|for) (unknown|unspecified|n\/a|\?+)$/i.test(scope)) continue;
      const prior = claims.get(scope);
      const ref = "body:" + (index + 1);
      if (prior && prior.polarity !== match[1]) return [...new Set([prior.ref, ref])];
      claims.set(scope, { polarity: match[1], ref });
    }
  }
  return [];
}

// Normalize only the analysis view. Keep the original source for identity and display.
export function logicalLines(body: string) {
  return body.replace(/\r\n?/g, "\n");
}

export function prepareGate(source: Contribution, settings: GateProfile): Assessment {
  const profile = gateProfile.parse(settings);
  const { kind, title, label, body } = source;
  const limited = body === null || body.length > 8000 || title.length > 512 || label.length > 64;
  const text = limited ? "" : logicalLines(body ?? "");
  const input = {
    kind,
    title: title.slice(0, 512),
    body: text,
    labels: [label.slice(0, 64)],
    draft: false
  };
  const quality = assessQuality(input);
  const classification = kind === "pull" ? assessQuality({ ...input, kind: "issue" }) : quality;
  const type = classification.issueType;
  const intent: Intent = /^(refactor|maintenance)$/i.test(label)
    ? "maintenance"
    : type === "enhancement"
      ? "feature"
      : type === "bug" || type === "documentation"
        ? type
        : "unknown";
  const required: Criterion[] = kind === "pull" ? [...requirements.pull] : [...requirements[intent]];
  if (intent === "bug" && kind === "issue" && profile.requireEnvironment) required.push("environment");
  const cleaned = text.replace(/<!--[\s\S]*?-->/g, (match) => match.replace(/[^\n]/g, " "));
  const lines = indexSections(cleaned.split("\n"));
  // Index the next nonblank line once, keeping original logical line numbers.
  const following: number[] = [];
  let nextLine = lines.length;
  for (let i = lines.length - 1; i >= 0; i--) {
    following[i] = nextLine;
    if (lines[i].name || lines[i].value) nextLine = i;
  }
  const criteria = [...required, ...(kind === "pull" ? ["context" as const] : [])].map(
    (criterion): Finding => {
      const support = new Set<string>(),
        attempts = new Set<string>();
      for (const [i, line] of lines.entries()) {
        const heading = headings[criterion].test(line.name);
        if (criterion === "steps" && !line.eligible) continue;
        const action =
          criterion === "steps" &&
          (line.inSteps || /^\d+[.)]\s+|^(?:GET|POST|PUT|DELETE|PATCH|HEAD)\s+\//i.test(line.value)) &&
          procedure(line.value);
        const linked = criterion === "context" && /#\d+/.test(line.value);
        const claim = criterion === "steps" && /\breproduc(?:ed|es|ible|e)\b/i.test(line.value);
        if (!heading && !action && !linked && !claim) continue;
        const followingLine = lines[following[i]];
        const next = heading && !line.value && followingLine && !followingLine.name;
        const value = next ? followingLine.value : line.value;
        const ref = "body:" + ((next ? following[i] : i) + 1);
        attempts.add(ref);
        if (criterion === "steps" && !procedure(value)) continue;
        if (criterion === "context" && !/#\d+|https?:\/\//i.test(value)) continue;
        if (
          criterion === "testing" &&
          /^(?:all )?tests? (?:passed|pass|green)|^tested locally|^ci passed|^(?:i )?(?:tested|verified|passed)(?: successfully)?[.!]*$/i.test(
            value
          )
        )
          continue;
        if (
          value &&
          /[\p{L}\p{N}]/u.test(value) &&
          !/^(unknown|none|n\/a|todo|tbd|yes|done|tested|passed|works|not tested|unavailable|not available)$/i.test(
            value.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
          )
        )
          support.add(ref);
      }
      const na =
        (criterion === "context" && !attempts.size) ||
        (criterion === "testing" && intent === "documentation");
      const conflict = criterion === "steps" ? conflictLines(lines) : [];
      if (!na && !limited && conflict.length)
        return { criterion, state: "contradictory", references: conflict };
      const unavailable =
        criterion === "testing" &&
        /^(?:tests?|testing|verification):\s*(?:unavailable|not available)\s*$/im.test(cleaned);
      const state = na
        ? "not applicable"
        : limited || unavailable
          ? "unavailable"
          : support.size
            ? "satisfied"
            : attempts.size
              ? "partial"
              : "missing";
      return {
        criterion,
        state,
        references:
          state === "not applicable" ? [] : [...(state === "satisfied" ? support : attempts)].slice(0, 4)
      };
    }
  );
  const missing = criteria
    .filter((c) => c.state === "missing" || c.state === "partial")
    .map((c) => c.criterion);
  const abstained = limited || !required.length || criteria.some((c) => c.state === "unavailable");
  const conflict = criteria.some((c) => c.state === "contradictory");
  return {
    stage10Findings: quality.findings.map((f) => f.code),
    version: gateVersion,
    source,
    profile,
    intent,
    criteria,
    missing,
    abstained,
    decision: null,
    coverage: abstained ? "partial" : "complete",
    outcome: abstained
      ? "Insufficient evidence"
      : conflict
        ? "Needs maintainer judgment"
        : missing.length
          ? "Needs clarification"
          : "Ready for triage",
    next: abstained
      ? "Check the original description and intent."
      : conflict
        ? "Check the conflicting reproduction claims."
        : missing.length
          ? "Ask for details about " + missing.join(", ") + "."
          : "Review the contribution for triage."
  };
}
