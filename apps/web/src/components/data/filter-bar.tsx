import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/icons";

export function FilterBar({
  action,
  resetHref,
  children
}: {
  action: string;
  resetHref: string;
  children: ReactNode;
}) {
  return (
    <form
      method="get"
      action={action}
      className="flex flex-wrap items-end gap-3 border-b border-rule pb-4"
    >
      {children}
      <div className="ml-auto flex items-center gap-2">
        <button
          type="submit"
          className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-blue bg-blue px-3 text-xs font-medium text-paper hover:border-blue-deep hover:bg-blue-deep"
        >
          <Icon name="filter" size={13} />
          Apply
        </button>
        <Link
          href={resetHref}
          className="inline-flex h-8 items-center rounded-sm px-2 text-xs text-ink-soft hover:bg-paper-sunk hover:text-ink"
        >
          Reset
        </Link>
      </div>
    </form>
  );
}

export function FilterField({
  label,
  children
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-[140px] flex-1 flex-col gap-1 text-2xs text-ink-muted sm:flex-none">
      {label}
      {children}
    </label>
  );
}
