import Link from "next/link";

import { Icon } from "@/components/icons";
import { SectionHeading } from "@/components/ui/section-heading";
import type { WorkspaceInsights } from "@/lib/api/types";
import { route } from "@/lib/navigation";

const typeLabels: Record<WorkspaceInsights["insights"][number]["type"], string> = {
  first_response: "First response",
  review_bottleneck: "Review concentration",
  waiting_review: "Review wait",
  missing_context: "Recurring context gap",
  unanswered_feedback: "Unanswered feedback"
};

export function MaintenanceSignals({
  insights,
  workspaceSlug
}: {
  insights: WorkspaceInsights | null;
  workspaceSlug: string;
}) {
  if (!insights || insights.insights.length === 0) return null;

  return (
    <section aria-labelledby="signals-heading" className="mt-12">
      <SectionHeading
        id="signals-heading"
        title="Maintenance signals"
        aside="Evidence-backed"
        description="Operational observations from stored conversations. These are not contributor scores, rankings, or predictions."
      />

      <ul className="mt-2 divide-y divide-rule border-b border-rule">
        {insights.insights.slice(0, 4).map((insight) => (
          <li key={insight.type} className="py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <div className="min-w-0">
                <p className="text-2xs font-medium text-ink-muted">
                  {typeLabels[insight.type]}
                </p>
                <h3 className="mt-0.5 text-sm font-medium text-ink">{insight.title}</h3>
              </div>
              <p className="text-2xs text-ink-muted">
                {insight.count} {insight.count === 1 ? "conversation" : "conversations"} ·{" "}
                {insight.confidence} confidence
              </p>
            </div>

            <p className="mt-1.5 max-w-[76ch] text-xs leading-5 text-ink-soft">
              {insight.summary}
            </p>
            <p className="mt-1 max-w-[76ch] text-2xs leading-5 text-ink-muted">
              <span className="font-medium text-ink-soft">What could help:</span>{" "}
              {insight.recommendation}
            </p>

            {insight.evidence[0] ? (
              <p className="mt-1.5 text-2xs text-ink-muted">
                <span className="font-medium text-ink-soft">
                  {insight.evidence[0].label}:
                </span>{" "}
                {insight.evidence[0].detail}
              </p>
            ) : null}

            {insight.examples.length > 0 ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs">
                <span className="text-ink-faint">Examples</span>
                {insight.examples.map((example) => (
                  <a
                    key={example.id}
                    href={example.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-ink-muted underline decoration-rule-strong underline-offset-2 hover:text-ink"
                  >
                    #{example.number} {example.repository}
                    <Icon name="arrowUpRight" size={11} />
                  </a>
                ))}
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-ink-muted">
        <Link
          href={route.inbox(workspaceSlug)}
          className="font-medium text-blue underline decoration-blue/25 underline-offset-2 hover:text-blue-deep"
        >
          Open the inbox
        </Link>
        <span>
          Scan: {insights.scanned.openIssues} open issues ·{" "}
          {insights.scanned.openPullRequests} open pull requests
          {insights.scanned.truncated ? " · partial" : ""}
        </span>
      </div>
    </section>
  );
}
