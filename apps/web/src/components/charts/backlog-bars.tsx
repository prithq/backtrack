import type { BacklogSummary } from "@/lib/view";

export function BacklogBars({ backlog }: { backlog: BacklogSummary }) {
  const total = backlog.total;
  const active = Math.max(0, total - backlog.stale);
  const staleShare = total > 0 ? (backlog.stale / total) * 100 : 0;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <p className="font-display text-3xl leading-none text-ink tabular">{total}</p>
        <p className="text-xs text-ink-muted">open issues</p>
      </div>

      <div className="mt-6">
        <div
          className="flex h-2.5 w-full overflow-hidden rounded-xs bg-paper-inset"
          role="img"
          aria-label={`${active} of ${total} open issues show activity inside the stale window; ${backlog.stale} are stale.`}
        >
          <span className="bg-green" style={{ width: `${100 - staleShare}%` }} />
          <span className="bg-amber" style={{ width: `${staleShare}%` }} />
        </div>

        <dl className="mt-5 space-y-2.5">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="size-1.5 shrink-0 bg-green" aria-hidden="true" />
            <dt className="flex-1 text-ink-soft">Active inside the stale window</dt>
            <dd className="w-9 text-right text-ink tabular">{active}</dd>
            <dd className="w-9 text-right text-ink-muted tabular">
              {total > 0 ? Math.round((active / total) * 100) : 0}%
            </dd>
          </div>
          <div className="flex items-center gap-2.5 text-xs">
            <span className="size-1.5 shrink-0 bg-amber" aria-hidden="true" />
            <dt className="flex-1 text-ink-soft">Stale</dt>
            <dd className="w-9 text-right text-ink tabular">{backlog.stale}</dd>
            <dd className="w-9 text-right text-ink-muted tabular">
              {Math.round(staleShare)}%
            </dd>
          </div>
          <div className="flex items-center gap-2.5 text-xs">
            <span className="size-1.5 shrink-0 bg-rule-strong" aria-hidden="true" />
            <dt className="flex-1 text-ink-soft">Unassigned</dt>
            <dd className="w-9 text-right text-ink tabular">{backlog.unassigned}</dd>
            <dd className="w-9 text-right text-ink-muted tabular">
              {total > 0 ? Math.round((backlog.unassigned / total) * 100) : 0}%
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1.5 border-t border-rule pt-3 text-2xs text-ink-muted">
        <span>
          Composition comes from the latest metric snapshot, not a fresh issue scan.
        </span>
      </div>
    </div>
  );
}
