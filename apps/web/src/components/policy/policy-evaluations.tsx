import { Icon } from "@/components/icons";
import { SectionHeading } from "@/components/ui/section-heading";
import type {
  PolicyEvaluation,
  PolicyEvaluationPage,
  PolicyRuleResult
} from "@/lib/api/types";
import { formatDateTime, formatRelativeTime } from "@/lib/dates";

const ruleStatusLabel: Record<PolicyRuleResult["status"], string> = {
  matched: "Matched",
  not_matched: "Did not match",
  insufficient_evidence: "Evidence unavailable",
  blocked: "Blocked by safety",
  disabled: "Disabled"
};

const evaluationStatusLabel: Record<PolicyEvaluation["status"], string> = {
  evaluated: "Evaluated",
  partial: "Partial evidence",
  failed: "Failed safely"
};

const trustLabel = (value: string) =>
  value === "act_with_undo"
    ? "act with undo"
    : value;

function RuleResult({ rule }: { rule: PolicyRuleResult }) {
  return (
    <li className="border-t border-rule-soft py-2.5 first:border-t-0 first:pt-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="font-mono text-2xs text-ink-muted">{rule.ruleId}</p>
        <p className="text-2xs text-ink-muted">{ruleStatusLabel[rule.status]}</p>
      </div>
      <p className="mt-1 text-2xs leading-5 text-ink-soft">{rule.reason}</p>

      {rule.proposedAction ? (
        <p className="mt-1 text-2xs leading-5 text-ink-muted">
          <span className="font-medium text-ink-soft">Proposed:</span>{" "}
          {rule.proposedAction.label}
          {rule.proposedAction.login ? ` for @${rule.proposedAction.login}` : ""}
          {rule.proposedAction.target ? ` (${rule.proposedAction.target})` : ""}.
          {" "}
          {rule.simulated ? "Simulated only." : "No action would run."}
        </p>
      ) : null}

      <p className="mt-1 text-2xs text-ink-muted">
        Configured trust: {trustLabel(rule.configuredTrust)} · effective permission:{" "}
        {rule.effectivePermission} · {rule.executionEligibility.replaceAll("_", " ")}
      </p>

      {rule.blockedReasons.length > 0 ? (
        <ul className="mt-1 space-y-0.5 text-2xs leading-5 text-amber">
          {rule.blockedReasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}

      {rule.evidenceRefs.length > 0 ? (
        <details className="mt-1">
          <summary className="text-2xs text-ink-muted">Evidence references</summary>
          <ul className="mt-1 space-y-0.5 text-2xs leading-5 text-ink-muted">
            {rule.evidenceRefs.map((ref) => (
              <li key={`${ref.source}:${ref.ref}`}>{ref.detail}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

function EvaluationRow({ evaluation }: { evaluation: PolicyEvaluation }) {
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
        <div className="min-w-0">
          <p className="text-base font-semibold text-ink">
            {evaluation.resource.kind === "pull" ? "PR" : "Issue"} #
            {evaluation.resource.number} {evaluation.resource.title}
          </p>
          <p className="mt-0.5 text-2xs text-ink-muted">
            {evaluationStatusLabel[evaluation.status]} ·{" "}
            {evaluation.matchedCount} rule{evaluation.matchedCount === 1 ? "" : "s"}{" "}
            matched · {evaluation.status === "partial" ? "some evidence unavailable" : "bounded evaluation"}
          </p>
        </div>
        <div className="flex items-center gap-3 text-2xs text-ink-muted">
          <span>{formatRelativeTime(evaluation.evaluatedAt)}</span>
          <a
            href={evaluation.resource.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-ink-soft underline decoration-rule-strong underline-offset-2 hover:text-ink"
          >
            GitHub
            <Icon name="arrowUpRight" size={11} />
          </a>
        </div>
      </div>

      <p className="mt-1 text-2xs text-ink-muted">
        {evaluation.simulated
          ? "A recommendation was simulated. No GitHub action was executed."
          : "No action was simulated. No GitHub action was executed."}
      </p>

      {evaluation.rules.filter(rule=>rule.simulated && rule.proposedAction).map(rule=>
        <p key={rule.ruleId} className="mt-2 font-medium">Would suggest {rule.proposedAction?.label}{rule.proposedAction?.target ? " · "+rule.proposedAction.target : ""}</p>)}
      <details className="mt-2">
        <summary className="text-2xs font-medium text-ink-muted">
          Rule results ({evaluation.rules.length})
        </summary>
        <ul className="mt-1">
          {evaluation.rules.map((rule) => (
            <RuleResult key={`${evaluation.id}:${rule.ruleId}`} rule={rule} />
          ))}
        </ul>
      </details>
    </li>
  );
}

export function PolicyEvaluations({
  page
}: {
  page: PolicyEvaluationPage | null;
}) {
  if (!page) return <p role="alert" className="mt-6 text-sm text-rust">Evaluation history is unavailable. Reload to try again.</p>;
  if (page.items.length === 0 && page.offset>0) return <p className="mt-6">No more evaluations on this page.</p>;
  if (page.items.length === 0) {
    return (
      <section aria-labelledby="policy-evaluations" className="mt-12">
        <SectionHeading
          id="policy-evaluations"
          title="Shadow evaluations"
          aside="No runs"
          description="A bounded evaluation of current inbox items. It records recommendations only."
        />
        <p className="mt-4 max-w-[62ch] text-xs leading-5 text-ink-muted">
          No shadow evaluation has been recorded yet. Once the policy is valid,
          an owner or admin can run a bounded evaluation against the current
          inbox. Nothing is written to GitHub.
        </p>
      </section>
    );
  }

  const run = page.run;
  return (
    <section aria-labelledby="policy-evaluations" className="mt-12">
      <SectionHeading
        id="policy-evaluations"
        title="Shadow evaluations"
        aside={
          run
            ? `Latest run · ${formatDateTime(run.completedAt ?? run.startedAt)}`
            : `${page.total} recorded`
        }
        description="Recorded simulations cover the evaluated conversations only."
      />

      <details className="mt-4 text-xs text-ink-soft"><summary>Run details and scope ↓</summary>
        {run ? (
          <p>
            <span className="font-medium text-ink">Latest run:</span>{" "}
            {run.evaluatedCount} {run.evaluatedCount === 1 ? "resource" : "resources"}{" "}
            evaluated · {run.matchedCount} matched · {run.simulatedCount} simulated ·{" "}
            {run.blockedCount} blocked · 0 executed.
            {run.status !== "completed" ? (
              <span className="text-amber">
                {" "}
                {run.status === "partial"
                  ? "Some resources had incomplete evidence."
                  : "The run failed safely."}
              </span>
            ) : null}
          </p>
        ) : (
          <p>{page.total} recorded evaluations.</p>
        )}
        <p className="mt-1 text-2xs text-ink-muted">
          {page.summary.evaluated} evaluated · {page.summary.matched} matched ·{" "}
          {page.summary.insufficient} with incomplete evidence ·{" "}
          {page.summary.blocked} with blocked actions · {page.summary.simulated}{" "}
          simulated · {page.summary.executed} executed.
        </p>
        <p className="mt-1 text-2xs text-ink-muted">
          Scope: {page.summary.scope === "latest_run" ? "latest run" : "returned page"}.
          The evaluation is limited to the current inbox page, not the full repository backlog.
        </p>
      </details>

      <ul className="divide-y divide-rule border-b border-rule">
        {page.items.map((evaluation) => (
          <EvaluationRow key={evaluation.id} evaluation={evaluation} />
        ))}
      </ul>

      {page.hasMore ? (
        <p className="mt-3 text-2xs text-ink-muted">
          Showing {page.items.length} of {page.total} recorded evaluations.
        </p>
      ) : null}
    </section>
  );
}
