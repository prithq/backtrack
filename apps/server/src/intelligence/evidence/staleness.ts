import type {
  EvidenceEvent,
  EvidenceResource,
  StalenessAssessmentDto,
  StalenessState
} from "./types.js";
import { excerpt, hasPhrase, daysSince } from "./text.js";

export interface StalenessDecisionInput {
  value: StalenessState | "AUTO";
  note: string | null;
  actor: { id: string; name: string | null } | null;
  createdAt: Date;
}

export interface StalenessOptions {
  now: Date;
  graceDays: number;
  abandonedAfterDays: number;
}

export const STALENESS_GRACE_DAYS = 7;
export const STALENESS_ABANDONED_AFTER_DAYS = 180;

const SECURITY_LABELS = new Set(["security", "vulnerability", "cve", "security-advisory"]);
const HELP_LABELS = new Set(["help wanted", "good first issue", "good-first-issue"]);
const EXEMPT_LABELS = new Set([
  "roadmap",
  "pinned",
  "no-stale",
  "no stale",
  "maintainer-exempt",
  "maintainer exempt",
  "keep-open",
  "keep open"
]);
const BLOCKED_LABELS = new Set([
  "blocked",
  "waiting-on-external",
  "waiting on external",
  "upstream",
  "needs-upstream",
  "external-dependency"
]);

const labelsOf = (resource: EvidenceResource) =>
  new Set(resource.labels.map((label) => label.trim().toLowerCase()));

const eventSummary = (event: EvidenceEvent): string => {
  const actor = event.actorLogin ? ` by @${event.actorLogin}` : "";
  switch (event.kind) {
    case "created":
      return `${event.summary}${actor}`;
    case "comment":
      return `Comment${actor}`;
    case "review":
      return `Review${actor}${event.reviewState ? ` (${event.reviewState.toLowerCase().replaceAll("_", " ")})` : ""}`;
    case "review_comment":
      return `Inline review comment${actor}`;
  }
};

const evidenceEvent = (event: EvidenceEvent) => ({
  at: event.at.toISOString(),
  actorLogin: event.actorLogin,
  kind: event.kind,
  summary: eventSummary(event)
});

const label = (state: StalenessState): string => {
  switch (state) {
    case "waiting_for_maintainer":
      return "Waiting for maintainer";
    case "waiting_for_contributor":
      return "Waiting for contributor";
    case "waiting_for_review":
      return "Waiting for review";
    case "blocked":
      return "Blocked";
    case "awaiting_information":
      return "Awaiting information";
    case "potentially_abandoned":
      return "Possibly abandoned";
    case "recently_active":
      return "Recently active";
    case "exempt":
      return "Exempt";
    case "resolved":
      return "Resolved";
    case "unknown":
      return "Waiting state unclear";
  }
};

const waitingSummary = (
  state: StalenessState,
  lastEvent: EvidenceEvent | null,
  lastResponse: EvidenceEvent | null,
  days: number
): string => {
  const actor = lastEvent?.actorLogin ? `@${lastEvent.actorLogin}` : "the author";
  switch (state) {
    case "waiting_for_maintainer":
      return lastResponse
        ? `${actor} was the last to respond ${days} days ago; a maintainer decision is still pending.`
        : `No response from another participant has been recorded since ${actor} opened it ${days} days ago.`;
    case "waiting_for_contributor":
      return lastResponse
        ? `The last response was from @${lastResponse.actorLogin ?? "a reviewer"} ${days} days ago; the contributor has not replied.`
        : `The contributor has not completed the next step ${days} days after the last activity.`;
    case "waiting_for_review":
      return `No review has been submitted ${days} days after the pull request became ready.`;
    case "blocked":
      return `The conversation is marked as blocked and may depend on an external change ${days} days after the last activity.`;
    case "awaiting_information":
      return `The latest response asks for information; the author has not replied for ${days} days.`;
    case "potentially_abandoned":
      return `No participant has responded and no activity has been recorded for ${days} days.`;
    case "recently_active":
      return `The last activity was ${days} days ago, within the ${STALENESS_GRACE_DAYS}-day grace period.`;
    case "exempt":
      return "This conversation is exempt from staleness classification by a label or a maintainer decision.";
    case "resolved":
      return "The conversation is closed or merged.";
    case "unknown":
      return "The stored events do not establish which party is waiting.";
  }
};

const latestOverride = (
  decisions: StalenessDecisionInput[]
): (StalenessDecisionInput & { value: StalenessState }) | null => {
  const sorted = [...decisions].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
  );
  const latest = sorted.at(-1) ?? null;
  if (!latest || latest.value === "AUTO") return null;
  return latest as StalenessDecisionInput & { value: StalenessState };
};

export const classifyStaleness = (
  resource: EvidenceResource,
  options: StalenessOptions = {
    now: new Date(),
    graceDays: STALENESS_GRACE_DAYS,
    abandonedAfterDays: STALENESS_ABANDONED_AFTER_DAYS
  },
  decisions: StalenessDecisionInput[] = []
): StalenessAssessmentDto => {
  const now = options.now;
  const events = [...resource.events].sort((a, b) => a.at.getTime() - b.at.getTime());
  const authorId = resource.author?.id ?? null;
  const lastEvent = events.at(-1) ?? null;
  const lastResponse =
    [...events].reverse().find((event) => authorId === null || event.actorId !== authorId) ?? null;
  const lastEventAt = lastEvent?.at ?? resource.createdAt;
  const waitingSinceDays = daysSince(lastEventAt, now);
  const ageDays = daysSince(resource.createdAt, now);
  const override = latestOverride(decisions);
  const labels = labelsOf(resource);
  const evidence: StalenessAssessmentDto["evidence"] = [];

  if (lastEvent) {
    evidence.push({
      label: "Last activity",
      detail: `${eventSummary(lastEvent)} · ${waitingSinceDays} ${waitingSinceDays === 1 ? "day" : "days"} ago.`,
      source: lastEvent.kind === "review" ? "review" : "comment"
    });
  }
  evidence.push({
    label: "Last response from another participant",
    detail: lastResponse
      ? `${eventSummary(lastResponse)} · ${daysSince(lastResponse.at, now)} days ago.`
      : "None recorded.",
    source: lastResponse?.kind === "review" ? "review" : "comment"
  });
  if (resource.requestedReviewers.length > 0) {
    evidence.push({
      label: "Requested reviewers",
      detail: resource.requestedReviewers.map((login) => `@${login}`).join(", "),
      source: "pull_request"
    });
  }
  if (resource.assignees.length > 0) {
    evidence.push({
      label: "Assignees",
      detail: resource.assignees.map((login) => `@${login}`).join(", "),
      source: "issue"
    });
  }
  if (resource.labels.length > 0) {
    evidence.push({
      label: "Labels",
      detail: resource.labels.join(", "),
      source: "repository"
    });
  }

  const base = {
    lastEvent: lastEvent ? evidenceEvent(lastEvent) : null,
    lastResponse: lastResponse ? evidenceEvent(lastResponse) : null,
    waitingSinceDays,
    canOverride: resource.state === "OPEN"
  };

  if (resource.state !== "OPEN") {
    return {
      ...base,
      state: "resolved",
      label: label("resolved"),
      summary: waitingSummary("resolved", lastEvent, lastResponse, waitingSinceDays),
      confidence: "high",
      certainty: "observed",
      exemption: null,
      evidence,
      override: null
    };
  }

  if (override) {
    const state = override.value;
    return {
      ...base,
      state,
      label: label(state),
      summary:
        override.note ??
        `Classified by a maintainer${override.actor?.name ? ` (${override.actor.name})` : ""}.`,
      confidence: "high",
      certainty: "observed",
      exemption:
        state === "exempt"
          ? {
              code: "maintainer_override",
              label: "Maintainer exemption",
              reason: override.note ?? "A maintainer exempted this conversation."
            }
          : null,
      evidence: [
        ...evidence,
        {
          label: "Maintainer decision",
          detail: `The waiting state was set to "${label(state)}"${
            override.actor?.name ? ` by ${override.actor.name}` : ""
          }.`,
          source: "decision"
        }
      ],
      override: {
        value: state,
        note: override.note,
        actor: override.actor,
        updatedAt: override.createdAt.toISOString()
      }
    };
  }

  const exemptLabel = [...labels].find(
    (entry) => SECURITY_LABELS.has(entry) || HELP_LABELS.has(entry) || EXEMPT_LABELS.has(entry)
  );
  if (exemptLabel) {
    const isSecurity = SECURITY_LABELS.has(exemptLabel);
    const isHelp = HELP_LABELS.has(exemptLabel);
    const reason = isSecurity
      ? "Security-sensitive conversations are not aged out by this rule."
      : isHelp
        ? "Help-wanted and good-first-issue work is intentionally left open for contributors."
        : "The repository labels this conversation as exempt from staleness.";
    return {
      ...base,
      state: "exempt",
      label: label("exempt"),
      summary: reason,
      confidence: "high",
      certainty: "deterministic",
      exemption: {
        code: isSecurity ? "security_label" : isHelp ? "help_wanted" : "repository_exemption",
        label: isSecurity ? "Security label" : isHelp ? "Help wanted" : "Repository exemption",
        reason
      },
      evidence: [
        ...evidence,
        {
          label: "Exemption",
          detail: `The "${exemptLabel}" label applies.`,
          source: "repository"
        }
      ],
      override: null
    };
  }

  const blockedLabel = [...labels].find((entry) => BLOCKED_LABELS.has(entry));
  const blockedBody =
    hasPhrase(resource.body ?? "", [
      "blocked by",
      "blocked on",
      "depends on",
      "waiting on external",
      "waiting for upstream"
    ]) && hasPhrase(resource.body ?? "", ["http", "issue", "pr", "upstream", "release"]);
  if (blockedLabel || blockedBody) {
    return {
      ...base,
      state: "blocked",
      label: label("blocked"),
      summary: waitingSummary("blocked", lastEvent, lastResponse, waitingSinceDays),
      confidence: blockedLabel ? "high" : "moderate",
      certainty: blockedLabel ? "deterministic" : "inference",
      exemption: null,
      evidence: [
        ...evidence,
        {
          label: "Blocking signal",
          detail: blockedLabel
            ? `The "${blockedLabel}" label applies.`
            : "The description says the work is blocked by or depends on another change.",
          source: blockedLabel ? "repository" : "issue"
        }
      ],
      override: null
    };
  }

  if (waitingSinceDays < options.graceDays) {
    return {
      ...base,
      state: "recently_active",
      label: label("recently_active"),
      summary: waitingSummary("recently_active", lastEvent, lastResponse, waitingSinceDays),
      confidence: "high",
      certainty: "observed",
      exemption: null,
      evidence,
      override: null
    };
  }

  if (resource.kind === "pull" && resource.draft) {
    return {
      ...base,
      state: "waiting_for_contributor",
      label: label("waiting_for_contributor"),
      summary:
        "The pull request is a draft. The author has not marked it ready for review, so it is not waiting on a maintainer yet.",
      confidence: "high",
      certainty: "deterministic",
      exemption: null,
      evidence: [
        ...evidence,
        {
          label: "Draft state",
          detail: "The pull request is still marked as a draft.",
          source: "pull_request"
        }
      ],
      override: null
    };
  }

  const reviews = [...resource.reviews]
    .filter((review) => review.submittedAt !== null && review.authorId !== authorId)
    .sort((a, b) => (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0));
  const lastReview = reviews.at(-1) ?? null;
  const lastReviewAt = lastReview?.submittedAt ?? null;
  const authorAfterReview =
    lastReviewAt !== null &&
    events.some((event) => event.at > lastReviewAt && event.actorId === authorId);

  if (lastReview?.state === "CHANGES_REQUESTED" && !authorAfterReview) {
    return {
      ...base,
      state: "waiting_for_contributor",
      label: label("waiting_for_contributor"),
      summary: `Changes were requested${lastReview.authorLogin ? ` by @${lastReview.authorLogin}` : ""}; the contributor has not responded for ${waitingSinceDays} days.`,
      confidence: "high",
      certainty: "deterministic",
      exemption: null,
      evidence: [
        ...evidence,
        {
          label: "Review decision",
          detail: `Changes requested${lastReview.authorLogin ? ` by @${lastReview.authorLogin}` : ""}${lastReviewAt ? ` on ${lastReviewAt.toISOString().slice(0, 10)}` : ""}.`,
          source: "review"
        }
      ],
      override: null
    };
  }

  if (lastReview?.state === "APPROVED" && !authorAfterReview) {
    return {
      ...base,
      state: "waiting_for_maintainer",
      label: label("waiting_for_maintainer"),
      summary: `The pull request was approved${lastReview.authorLogin ? ` by @${lastReview.authorLogin}` : ""} ${waitingSinceDays} days ago, but has not been merged or closed.`,
      confidence: "high",
      certainty: "deterministic",
      exemption: null,
      evidence: [
        ...evidence,
        {
          label: "Review decision",
          detail: `Approved${lastReview.authorLogin ? ` by @${lastReview.authorLogin}` : ""}${lastReviewAt ? ` on ${lastReviewAt.toISOString().slice(0, 10)}` : ""}.`,
          source: "review"
        }
      ],
      override: null
    };
  }

  const lastEventIsAuthor = lastEvent?.actorId === authorId;
  const noResponse = lastResponse === null;

  if (resource.kind === "pull" && reviews.length === 0) {
    const requested = resource.requestedReviewers.length > 0;
    return {
      ...base,
      state: "waiting_for_review",
      label: label("waiting_for_review"),
      summary: requested
        ? `Review was requested from ${resource.requestedReviewers.map((login) => `@${login}`).join(", ")}; no review has been submitted ${waitingSinceDays} days after the last activity.`
        : `No review has been submitted ${waitingSinceDays} days after the pull request became ready.`,
      confidence: requested || ageDays >= options.graceDays ? "high" : "moderate",
      certainty: "deterministic",
      exemption: null,
      evidence: [
        ...evidence,
        {
          label: "Review state",
          detail:
            "No submitted review by a participant other than the author is stored.",
          source: "review"
        }
      ],
      override: null
    };
  }

  if (lastEventIsAuthor || lastEvent === null) {
    const state: StalenessState =
      noResponse && ageDays >= options.abandonedAfterDays
        ? "potentially_abandoned"
        : "waiting_for_maintainer";
    return {
      ...base,
      state,
      label: label(state),
      summary: waitingSummary(state, lastEvent, lastResponse, waitingSinceDays),
      confidence:
        state === "potentially_abandoned" ? "low" : noResponse ? "high" : "moderate",
      certainty: state === "potentially_abandoned" ? "inference" : "deterministic",
      exemption: null,
      evidence,
      override: null
    };
  }

  const lastEventBody = lastEvent?.body ?? "";
  const asksForInformation =
    lastEvent?.kind === "comment" &&
    (lastEventBody.includes("?") ||
      hasPhrase(lastEventBody, [
        "please provide",
        "could you",
        "can you",
        "need more information",
        "need the",
        "what version",
        "which version",
        "steps to reproduce"
      ]));

  if (asksForInformation) {
    return {
      ...base,
      state: "awaiting_information",
      label: label("awaiting_information"),
      summary: `A response asks for more information; the author has not replied for ${waitingSinceDays} days.`,
      confidence: "moderate",
      certainty: "inference",
      exemption: null,
      evidence: [
        ...evidence,
        {
          label: "Latest response",
          detail: `The latest comment appears to ask for information: "${excerpt(lastEventBody, 120)}".`,
          source: "comment"
        }
      ],
      override: null
    };
  }

  return {
    ...base,
    state: "unknown",
    label: label("unknown"),
    summary: waitingSummary("unknown", lastEvent, lastResponse, waitingSinceDays),
    confidence: "low",
    certainty: "inference",
    exemption: null,
    evidence: [
      ...evidence,
      {
        label: "Unknown waiting party",
        detail:
          "Another participant responded last, but maintainer membership and the next expected action are not stored.",
        source: "derived"
      }
    ],
    override: null
  };
};
