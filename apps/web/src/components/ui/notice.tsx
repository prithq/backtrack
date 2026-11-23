import type { ReactNode } from "react";

import { Icon } from "@/components/icons";

export function Notice({
  tone = "success",
  title,
  children,
  action
}: {
  tone?: "success" | "info" | "attention";
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const rule =
    tone === "success"
      ? "border-l-green"
      : tone === "attention"
        ? "border-l-amber"
        : "border-l-blue";
  const icon = tone === "success" ? "check" : tone === "attention" ? "alert" : "clock";
  const iconColor =
    tone === "success" ? "text-green" : tone === "attention" ? "text-amber" : "text-blue";

  return (
    <div
      role={tone === "attention" ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-sm border border-rule border-l-2 bg-paper px-3.5 py-3 ${rule}`}
    >
      <Icon name={icon} size={15} className={`mt-0.5 shrink-0 ${iconColor}`} />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-ink">{title}</p>
        {children ? (
          <div className="mt-0.5 text-xs leading-5 text-ink-soft">{children}</div>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
