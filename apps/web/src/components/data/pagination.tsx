import Link from "next/link";

import { Icon } from "@/components/icons";
import { formatNumber } from "@/lib/format";

function hrefFor(
  basePath: string,
  params: Record<string, string | undefined>,
  offset: number
): string {
  const search = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (!value || key === "offset") continue;
    search.set(key, value);
  }

  if (offset > 0) search.set("offset", String(offset));
  const query = search.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export function Pagination({
  basePath,
  params,
  offset,
  limit,
  total
}: {
  basePath: string;
  params: Record<string, string | undefined>;
  offset: number;
  limit: number;
  total: number;
}) {
  if (total === 0) return null;

  const start = offset + 1;
  const end = Math.min(offset + limit, total);
  const previous = Math.max(0, offset - limit);
  const next = offset + limit;
  const hasPrevious = offset > 0;
  const hasNext = next < total;

  return (
    <nav
      aria-label="Pagination"
      className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3"
    >
      <p className="text-2xs text-ink-muted tabular">
        Showing {formatNumber(start)}–{formatNumber(end)} of {formatNumber(total)}
      </p>
      <div className="flex items-center gap-2">
        {hasPrevious ? (
          <Link
            href={hrefFor(basePath, params, previous)}
            className="inline-flex h-8 items-center gap-1 rounded-sm border border-rule bg-paper px-2.5 text-2xs text-ink-soft hover:border-rule-strong hover:bg-paper-sunk"
          >
            <Icon name="arrowRight" size={13} className="rotate-180" />
            Previous
          </Link>
        ) : (
          <span className="inline-flex h-8 items-center gap-1 rounded-sm border border-rule bg-paper px-2.5 text-2xs text-ink-faint">
            <Icon name="arrowRight" size={13} className="rotate-180" />
            Previous
          </span>
        )}
        {hasNext ? (
          <Link
            href={hrefFor(basePath, params, next)}
            className="inline-flex h-8 items-center gap-1 rounded-sm border border-rule bg-paper px-2.5 text-2xs text-ink-soft hover:border-rule-strong hover:bg-paper-sunk"
          >
            Next
            <Icon name="arrowRight" size={13} />
          </Link>
        ) : (
          <span className="inline-flex h-8 items-center gap-1 rounded-sm border border-rule bg-paper px-2.5 text-2xs text-ink-faint">
            Next
            <Icon name="arrowRight" size={13} />
          </span>
        )}
      </div>
    </nav>
  );
}
