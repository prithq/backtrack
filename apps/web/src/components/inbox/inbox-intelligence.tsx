"use client";

import { useCallback, useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { api, ApiError } from "@/lib/api/client";
import type {
  IntelligenceConfidence,
  IntelligenceDecisionInput,
  IntelligenceEvidence,
  ItemIntelligence,
  RelationshipCandidate,
  StalenessState
} from "@/lib/api/types";
import { newIdempotencyKey } from "@/lib/idempotency";

const confidenceText = (confidence: IntelligenceConfidence, certainty: string) => {
  const value =
    confidence === "high"
      ? "High confidence"
      : confidence === "moderate"
        ? "Moderate confidence"
        : "Low confidence";
  const kind =
    certainty === "observed"
      ? "observed"
      : certainty === "deterministic"
        ? "deterministic rule"
        : "inference";
  return `${value} · ${kind}`;
};

const statusLabel: Record<string, string> = {
  ready_for_review: "Ready for review",
  missing_context: "Missing context",
  needs_clarification: "Needs clarification",
  insufficient_information: "Insufficient information",
  unknown: "Not assessed"
};

const relationshipLabel: Record<string, string> = {
  potential_duplicate: "Potential duplicate",
  same_underlying_bug: "Same underlying bug",
  related: "Related",
  possible_resolution: "Possible resolution",
  follow_up: "Follow-up"
};

const stalenessOptions: { value: StalenessState | "auto"; label: string }[] = [
  { value: "auto", label: "Computed" },
  { value: "waiting_for_maintainer", label: "Waiting for maintainer" },
  { value: "waiting_for_contributor", label: "Waiting for contributor" },
  { value: "waiting_for_review", label: "Waiting for review" },
  { value: "awaiting_information", label: "Awaiting information" },
  { value: "blocked", label: "Blocked" },
  { value: "exempt", label: "Exempt" },
  { value: "unknown", label: "Unknown" }
];

function EvidenceList({ evidence }: { evidence: IntelligenceEvidence[] }) {
  return (
    <ul className="mt-1.5 space-y-1 text-2xs leading-5 text-ink-muted">
      {evidence.map((entry) => (
        <li key={`${entry.label}-${entry.detail}`}>
          <span className="font-medium text-ink-soft">{entry.label}:</span>{" "}
          {entry.detail}
        </li>
      ))}
    </ul>
  );
}

function DecisionButtons({
  children
}: {
  children: React.ReactNode;
}) {
  return <div className="mt-2 flex flex-wrap items-center gap-1.5">{children}</div>;
}

function SmallButton({
  children,
  onClick,
  disabled,
  tone = "neutral"
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "neutral" | "accent";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-7 items-center rounded-sm border px-2 text-2xs font-medium transition-colors disabled:opacity-50 ${
        tone === "accent"
          ? "border-blue bg-blue text-paper hover:border-blue-deep hover:bg-blue-deep"
          : "border-rule bg-paper text-ink-soft hover:border-rule-strong hover:bg-paper-sunk hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

export function InboxIntelligence({
  organizationId,
  issueId,
  onDefer
}: {
  organizationId: string;
  issueId: string;
  onDefer?: () => void;
}) {
  const [data, setData] = useState<ItemIntelligence | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const intelligence = await api.getItemIntelligence(organizationId, issueId);
      setData(intelligence);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "The evidence reading could not be loaded."
      );
    } finally {
      setLoading(false);
    }
  }, [organizationId, issueId]);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (key: string, input: IntelligenceDecisionInput) => {
    setPending(key);
    setNotice(null);
    setError(null);
    try {
      await api.createIntelligenceDecision(
        organizationId,
        issueId,
        newIdempotencyKey(),
        input
      );
      await load();
      setNotice("Decision recorded. No GitHub resource was changed.");
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "The decision could not be recorded."
      );
    } finally {
      setPending(null);
    }
  };

  if (loading && !data) {
    return (
      <section aria-labelledby="inbox-intelligence" className="mt-6">
        <h3 id="inbox-intelligence" className="text-2xs font-semibold text-ink-muted">
          Evidence reading
        </h3>
        <p className="mt-2 text-xs text-ink-muted" role="status">
          Reading descriptions, comments, reviews, and history…
        </p>
      </section>
    );
  }

  if (!data) {
    return (
      <section aria-labelledby="inbox-intelligence" className="mt-6">
        <h3 id="inbox-intelligence" className="text-2xs font-semibold text-ink-muted">
          Evidence reading
        </h3>
        <p className="mt-2 text-xs leading-5 text-ink-muted" role="alert">
          {error ?? "The evidence reading is unavailable."} The inbox and GitHub
          actions still work.
        </p>
        <DecisionButtons>
          <SmallButton onClick={() => void load()}>Try again</SmallButton>
        </DecisionButtons>
      </section>
    );
  }

  const openFindings = data.quality.findings.filter(
    (finding) => finding.status === "open"
  );
  const dismissedFindings = data.quality.findings.filter(
    (finding) => finding.status !== "open"
  );
  const activeRelationships = data.relationships;
  const staleness = data.staleness;

  return (
    <section aria-labelledby="inbox-intelligence" className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="inbox-intelligence" className="text-2xs font-semibold text-ink-muted">
          Evidence reading
        </h3>
        <span className="text-2xs text-ink-faint">
          {data.quality.issueType === "unknown"
            ? "Type not classified"
            : data.quality.issueType}
        </span>
      </div>

      <div className="mt-2 rounded-sm border border-rule px-3 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-medium text-ink">
            {statusLabel[data.quality.status] ?? data.quality.status}
          </p>
          <p className="text-2xs text-ink-muted">
            {data.quality.isDraft ? "Draft · " : ""}
            {data.quality.findings.length} finding
            {data.quality.findings.length === 1 ? "" : "s"}
          </p>
        </div>
        <p className="mt-1 text-xs leading-5 text-ink-soft">{data.quality.summary}</p>
        {data.quality.typeEvidence.length > 0 ? (
          <p className="mt-1 text-2xs leading-5 text-ink-muted">
            {data.quality.typeEvidence[0]!.detail}
          </p>
        ) : null}

        {openFindings.length === 0 ? (
          <p className="mt-2 text-2xs text-ink-muted">
            No open context findings. This is not a review decision.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {openFindings.map((finding) => (
              <li key={finding.code} className="border-t border-rule-soft pt-3 first:border-t-0 first:pt-0">
                <details>
                <summary className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-ink">{finding.title} ↓</span>
                  <span className="text-2xs text-ink-muted">
                    {confidenceText(finding.confidence, finding.certainty)}
                  </span>
                </summary>
                <p className="mt-1 text-xs leading-5 text-ink-soft">{finding.summary}</p>
                <p className="mt-1 text-2xs leading-5 text-ink-muted">
                  <span className="font-medium text-ink-soft">Why it matters:</span>{" "}
                  {finding.whyItMatters}
                </p>
                <p className="mt-1 text-2xs leading-5 text-ink-muted">
                  <span className="font-medium text-ink-soft">Next step:</span>{" "}
                  {finding.suggestedAction}
                </p>
                {finding.reconsidered ? (
                  <p className="mt-1 text-2xs text-amber">
                    Reconsidered because the contribution changed after an earlier decision.
                  </p>
                ) : null}
                <EvidenceList evidence={finding.evidence} />
                <DecisionButtons>
                  <SmallButton
                    disabled={pending !== null}
                    onClick={() =>
                      void decide(`finding:${finding.code}:dismiss`, {
                        kind: "FINDING",
                        key: finding.code,
                        value: "DISMISSED",
                        evidenceSignature: finding.evidenceSignature
                      })
                    }
                  >
                    Dismiss finding
                  </SmallButton>
                  <SmallButton
                    disabled={pending !== null}
                    onClick={() =>
                      void decide(`finding:${finding.code}:na`, {
                        kind: "FINDING",
                        key: finding.code,
                        value: "NOT_APPLICABLE",
                        evidenceSignature: finding.evidenceSignature
                      })
                    }
                  >
                    Not applicable
                  </SmallButton>
                </DecisionButtons>
                </details>
              </li>
            ))}
          </ul>
        )}

        {dismissedFindings.length > 0 ? (
          <p className="mt-3 border-t border-rule-soft pt-2 text-2xs text-ink-muted">
            {dismissedFindings.length} finding
            {dismissedFindings.length === 1 ? "" : "s"} dismissed or marked not
            applicable. They will be reconsidered when the evidence changes.
          </p>
        ) : null}
      </div>

      {activeRelationships.length > 0 ? (
        <div className="mt-4">
          <h4 className="text-2xs font-semibold text-ink-muted">
            Possible relationships
          </h4>
          <ul className="mt-2 space-y-3">
            {activeRelationships.map((relationship) => (
              <RelationshipRow
                key={relationship.key}
                relationship={relationship}
                pending={pending}
                onDecide={(value) =>
                  void decide(`relationship:${relationship.candidate.id}:${value}`, {
                    kind: "RELATIONSHIP",
                    key: relationship.key,
                    relatedIssueId: relationship.candidate.id,
                    value,
                    evidenceSignature: relationship.evidenceSignature
                  })
                }
              />
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-4 text-2xs leading-5 text-ink-muted">
          No evidence-backed relationship was found in the most recently updated
          conversations in this repository.
        </p>
      )}

      <div className="mt-4">
        <h4 className="text-2xs font-semibold text-ink-muted">Waiting context</h4>
        <div className="mt-2 rounded-sm border border-rule px-3 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-xs font-medium text-ink">{staleness.label}</p>
            <p className="text-2xs text-ink-muted">
              {confidenceText(staleness.confidence, staleness.certainty)}
              {staleness.waitingSinceDays !== null
                ? ` · ${staleness.waitingSinceDays} days since last activity`
                : ""}
            </p>
          </div>
          <p className="mt-1 text-xs leading-5 text-ink-soft">{staleness.summary}</p>
          {staleness.exemption ? (
            <p className="mt-1 text-2xs leading-5 text-ink-muted">
              {staleness.exemption.label}: {staleness.exemption.reason}
            </p>
          ) : null}
          <EvidenceList evidence={staleness.evidence} />
          {staleness.override ? (
            <p className="mt-1 text-2xs text-ink-muted">
              Maintainer decision: “{staleness.override.value.replaceAll("_", " ")}”
              {staleness.override.note ? ` — ${staleness.override.note}` : ""}.
            </p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {onDefer && <SmallButton onClick={onDefer} disabled={pending !== null}>
              Defer reminder
            </SmallButton>}
            {staleness.canOverride ? (
              <details className="relative">
                <summary className="inline-flex h-7 cursor-pointer items-center rounded-sm border border-rule bg-paper px-2 text-2xs font-medium text-ink-soft transition-colors hover:border-rule-strong hover:bg-paper-sunk">
                  Correct classification
                </summary>
                <StalenessOverrideForm
                  pending={pending}
                  current={staleness.override?.value ?? "auto"}
                  onApply={(value, note) =>
                    void decide("staleness", {
                      kind: "STALENESS",
                      key: "staleness",
                      value,
                      note: note || undefined
                    })
                  }
                />
              </details>
            ) : null}
          </div>
          {onDefer && <p className="mt-1.5 text-xs text-ink-muted">Deferring changes your list only.</p>}
        </div>
      </div>

      <div className="mt-4">
        <h4 className="text-2xs font-semibold text-ink-muted">Contributor context</h4>
        <div className="mt-2 space-y-1.5 text-2xs leading-5 text-ink-muted">
          <p>
            {data.contributor.author
              ? `@${data.contributor.author.login}`
              : "The author identity is unavailable."}
            {data.contributor.isFirstTimeContributor
              ? " · first stored contribution in this repository"
              : data.contributor.priorContributions !== null
                ? ` · ${data.contributor.priorContributions} prior contribution${data.contributor.priorContributions === 1 ? "" : "s"} in this repository`
                : ""}
          </p>
          <p>
            {data.contributor.firstResponseDays !== null
              ? `First response from another participant: ${data.contributor.firstResponseDays} day${data.contributor.firstResponseDays === 1 ? "" : "s"} after opening.`
              : data.contributor.awaitingFirstResponse
                ? "No response from another participant is stored."
                : "First response could not be calculated from stored history."}
          </p>
          {data.contributor.limitations.length > 0 ? (
            <p className="text-ink-faint">{data.contributor.limitations[0]}</p>
          ) : null}
        </div>
      </div>

      {data.item.kind === "pull" ? (
        <div className="mt-4">
          <h4 className="text-2xs font-semibold text-ink-muted">Review context</h4>
          <dl className="mt-2 divide-y divide-rule-soft border-y border-rule-soft text-2xs">
            <div className="flex items-baseline justify-between gap-4 py-1.5">
              <dt className="text-ink-muted">Requested reviewers</dt>
              <dd className="text-ink-soft">
                {data.review.requestedReviewers.length > 0
                  ? data.review.requestedReviewers.map((login) => `@${login}`).join(", ")
                  : "None"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-1.5">
              <dt className="text-ink-muted">Review state</dt>
              <dd className="text-ink-soft">{data.review.reviewState.replaceAll("_", " ")}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 py-1.5">
              <dt className="text-ink-muted">First review</dt>
              <dd className="text-ink-soft">
                {data.review.firstReviewDays !== null
                  ? `${data.review.firstReviewDays} days after opening`
                  : "No submitted review"}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="text-2xs text-ink-faint">
          {data.version} · {new Date(data.generatedAt).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit"
          })}
        </span>
      </div>

      {notice ? (
        <p role="status" className="mt-2 text-2xs text-green-deep">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-2xs text-rust">
          {error}
        </p>
      ) : null}

      <details className="mt-3 border-t border-rule pt-2">
        <summary className="text-2xs font-medium text-ink-muted">Analysis limits</summary>
        <ul className="mt-1.5 space-y-1 text-2xs leading-5 text-ink-muted">
          {data.limitations.map((limitation) => (
            <li key={limitation}>{limitation}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function RelationshipRow({
  relationship,
  pending,
  onDecide
}: {
  relationship: RelationshipCandidate;
  pending: string | null;
  onDecide: (value: "CONFIRMED_DUPLICATE" | "RELATED" | "DISMISSED") => void;
}) {
  const decided = relationship.status !== "suggested";

  return (
    <li className="rounded-sm border border-rule px-3 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-medium text-ink">
          {relationshipLabel[relationship.type] ?? relationship.type}
        </p>
        <p className="text-2xs text-ink-muted">
          {confidenceText(relationship.confidence, relationship.certainty)}
        </p>
      </div>
      <p className="mt-1 text-xs leading-5 text-ink-soft">{relationship.summary}</p>
      <a
        href={relationship.candidate.htmlUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-1 inline-flex items-center gap-1 text-2xs text-ink-soft underline decoration-rule-strong underline-offset-2 hover:text-ink"
      >
        #{relationship.candidate.number} {relationship.candidate.title}
        <Icon name="arrowUpRight" size={11} />
      </a>
      {relationship.reconsidered ? (
        <p className="mt-1 text-2xs text-amber">
          Reconsidered because the evidence changed after an earlier decision.
        </p>
      ) : null}
      <EvidenceList evidence={relationship.evidence} />
      {decided ? (
        <p className="mt-2 text-2xs font-medium text-ink-soft">
          Marked {relationship.status.replaceAll("_", " ")} by a maintainer.
        </p>
      ) : (
        <DecisionButtons>
          {relationship.type === "potential_duplicate" ||
          relationship.type === "same_underlying_bug" ? (
            <>
              <SmallButton
                tone="accent"
                disabled={pending !== null}
                onClick={() => onDecide("CONFIRMED_DUPLICATE")}
              >
                Confirm duplicate
              </SmallButton>
              <SmallButton disabled={pending !== null} onClick={() => onDecide("RELATED")}>
                Related, not duplicate
              </SmallButton>
            </>
          ) : (
            <SmallButton
              tone="accent"
              disabled={pending !== null}
              onClick={() => onDecide("RELATED")}
            >
              Confirm related
            </SmallButton>
          )}
          <SmallButton disabled={pending !== null} onClick={() => onDecide("DISMISSED")}>
            Dismiss
          </SmallButton>
        </DecisionButtons>
      )}
    </li>
  );
}

function StalenessOverrideForm({
  pending,
  current,
  onApply
}: {
  pending: string | null;
  current: StalenessState | "auto";
  onApply: (value: Exclude<IntelligenceDecisionInput["value"], "AUTO"> | "AUTO", note: string) => void;
}) {
  const [value, setValue] = useState<StalenessState | "auto">(current);
  const [note, setNote] = useState("");

  return (
    <div className="menu-panel right-0 w-[min(88vw,280px)] p-3">
      <label className="flex flex-col gap-1 text-2xs text-ink-muted">
        Waiting classification
        <select
          className="field"
          value={value}
          onChange={(event) => setValue(event.target.value as StalenessState | "auto")}
        >
          {stalenessOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-2 flex flex-col gap-1 text-2xs text-ink-muted">
        Note (optional)
        <input
          className="field"
          value={note}
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Why this classification is correct"
        />
      </label>
      <div className="mt-2 flex justify-end">
        <SmallButton
          tone="accent"
          disabled={pending !== null}
          onClick={() =>
            onApply(
              value === "auto"
                ? "AUTO"
                : (value.toUpperCase() as Exclude<IntelligenceDecisionInput["value"], "AUTO">),
              note.trim()
            )
          }
        >
          Save classification
        </SmallButton>
      </div>
    </div>
  );
}
