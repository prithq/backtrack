import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/icons";

type Tone = "empty" | "error" | "info";

const frame: Record<Tone, string> = {
  empty: "border-rule",
  error: "border-rust/35",
  info: "border-rule"
};

const mark: Record<Tone, string> = {
  empty: "border-rule bg-paper-sunk text-ink-muted",
  error: "border-rust/25 bg-rust-soft text-rust",
  info: "border-blue/20 bg-blue-soft text-blue"
};

const icon: Record<Tone, IconName> = {
  empty: "repositories",
  error: "alert",
  info: "check"
};

export function StatePanel({
  tone = "empty",
  title,
  description,
  action,
  detail
}: {
  tone?: Tone;
  title: string;
  description: string;
  action?: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <div className={`overflow-hidden rounded-md border bg-paper ${frame[tone]}`}>
      <div
        className={`grid gap-5 p-5 sm:p-6 ${
          detail ? "lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)] lg:gap-8" : ""
        }`}
      >
        <div className="max-w-[58ch]">
          <span
            className={`grid size-8 place-items-center rounded-sm border ${mark[tone]}`}
            aria-hidden="true"
          >
            <Icon name={icon[tone]} size={16} />
          </span>
          <h2 className="mt-4 text-base font-semibold text-ink">{title}</h2>
          <p className="mt-1.5 text-sm leading-6 text-ink-soft">{description}</p>
          {action ? <div className="mt-5 flex flex-wrap items-center gap-2">{action}</div> : null}
        </div>

        {detail ? (
          <div className="border-t border-rule pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <p className="text-2xs font-semibold text-ink-muted">Details</p>
            <div className="mt-2 text-xs leading-5 text-ink-soft">{detail}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
