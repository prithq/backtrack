import Link from "next/link";

import { Icon } from "@/components/icons";
import { Tag } from "@/components/ui/tag";
import type { AttentionItem } from "@/lib/api/types";
import { route } from "@/lib/navigation";

const severityLabel: Record<AttentionItem["severity"], string> = {
  now: "Act now",
  soon: "This week",
  watch: "Watch"
};

export function AttentionList({
  items,
  workspaceSlug,
  showRepository = false,
  showSeverity = false
}: {
  items: AttentionItem[];
  workspaceSlug: string;
  showRepository?: boolean;
  showSeverity?: boolean;
}) {
  if (items.length === 0) {
    return (
      <p className="border-b border-rule py-4 pl-3 text-xs text-ink-muted">
        No item currently meets the attention rules. This is a reading, not a
        promise that nothing is wrong.
      </p>
    );
  }

  return (
    <ul>
      {items.map((item) => {
        const href =
          item.kind === "issue"
            ? route.repoIssues(workspaceSlug, item.repository.name)
            : route.repoPulls(workspaceSlug, item.repository.name);

        return (
          <li key={item.id} className="border-b border-rule last:border-b-0">
            <Link href={href} className="row-link group flex items-start gap-3 py-3 pl-3 pr-2">
              <span
                className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-sm border border-rule bg-paper-sunk text-ink-muted"
                aria-hidden="true"
              >
                <Icon name={item.kind === "issue" ? "issues" : "pulls"} size={13} />
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-mono text-2xs text-ink-muted">#{item.number}</span>
                  <span className="text-xs font-medium leading-5 text-ink decoration-rule-strong underline-offset-2 group-hover:underline">
                    {item.title}
                  </span>
                </span>

                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs">
                  {showSeverity ? (
                    <Tag tone={item.severity === "now" ? "amber" : "neutral"}>
                      {severityLabel[item.severity]}
                    </Tag>
                  ) : null}
                  <span className="text-ink-soft">{item.reason.message}</span>
                  {showRepository ? (
                    <>
                      <span className="text-rule-strong" aria-hidden="true">
                        /
                      </span>
                      <span className="font-mono text-ink-muted">{item.repository.fullName}</span>
                    </>
                  ) : null}
                  {item.label ? (
                    <span className="rounded-full border border-rule bg-paper-sunk px-1.5 py-0.5 text-[10px] text-ink-muted">
                      {item.label}
                    </span>
                  ) : null}
                  {item.assignee ? (
                    <span className="inline-flex items-center gap-1 text-ink-muted">
                      <span
                        className="grid size-4 place-items-center rounded-full bg-paper-inset text-[9px] font-medium text-ink-soft"
                        aria-hidden="true"
                      >
                        {item.assignee.slice(0, 1).toUpperCase()}
                      </span>
                      @{item.assignee}
                    </span>
                  ) : (
                    <span className="font-medium text-amber">
                      {item.kind === "pull" ? "No reviewer signal" : "Unassigned"}
                    </span>
                  )}
                </span>
              </span>

              <Icon
                name="arrowRight"
                size={14}
                className="mt-1 shrink-0 text-rule-strong transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-visible:opacity-100"
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
