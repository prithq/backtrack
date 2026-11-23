interface HealthRulerProps {
  score: number;
  showZoneLabels?: boolean;
}

const zones = [
  { label: "At risk", from: 0, to: 40, className: "bg-rust/25" },
  { label: "Strained", from: 40, to: 60, className: "bg-amber/30" },
  { label: "Steady", from: 60, to: 80, className: "bg-green/35" },
  { label: "Healthy", from: 80, to: 100, className: "bg-green/60" }
] as const;

/**
 * A scalar ruler instead of a circular gauge. It shows the score in the context
 * of the four states, so "74" reads as a position, not a decorative dial.
 */
export function HealthRuler({ score, showZoneLabels = true }: HealthRulerProps) {
  const clamped = Math.max(0, Math.min(100, score));

  return (
    <div>
      <div className="relative pb-1 pt-3" role="img" aria-label={`Health index ${score} of 100`}>
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-paper-inset">
          {zones.map((zone) => (
            <span
              key={zone.label}
              className={zone.className}
              style={{ width: `${zone.to - zone.from}%` }}
            />
          ))}
        </div>

        <span
          className="absolute top-0.5 h-[20px] w-[2px] rounded-full bg-ink"
          style={{ left: `calc(${clamped}% - 1px)` }}
          aria-hidden="true"
        />
        <span
          className="absolute top-0 size-1.5 -translate-x-1/2 rotate-45 bg-ink"
          style={{ left: `${clamped}%` }}
          aria-hidden="true"
        />
      </div>

      {showZoneLabels ? (
        <div
          className="relative mt-1.5 hidden h-4 text-[11px] text-ink-muted sm:block"
          aria-hidden="true"
        >
          <span className="absolute left-0">0 At risk</span>
          <span className="absolute -translate-x-1/2" style={{ left: "40%" }}>
            40 Strained
          </span>
          <span className="absolute -translate-x-1/2" style={{ left: "60%" }}>
            60 Steady
          </span>
          <span className="absolute -translate-x-1/2" style={{ left: "80%" }}>
            80 Healthy
          </span>
          <span className="absolute right-0">100</span>
        </div>
      ) : (
        <div
          className="mt-1.5 flex items-center justify-between text-[11px] text-ink-muted"
          aria-hidden="true"
        >
          <span>0</span>
          <span>100</span>
        </div>
      )}
    </div>
  );
}

export function ComponentBar({
  label,
  score,
  weight,
  definition
}: {
  label: string;
  score: number | null;
  weight: number;
  definition: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs text-ink" title={definition}>
          {label}
        </p>
        <p
          className="text-xs tabular text-ink-muted"
          aria-label={
            score === null
              ? `${label}: no sample, ${Math.round(weight * 100)} percent of the index`
              : `${score} of 100, ${Math.round(weight * 100)} percent of the index`
          }
        >
          {score === null ? (
            <span className="text-[11px] text-ink-muted">No sample</span>
          ) : (
            <>
              <span className="font-medium text-ink">{score}</span>
              <span className="ml-1 text-[11px]">{Math.round(weight * 100)}%</span>
            </>
          )}
        </p>
      </div>
      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-paper-inset">
        <span
          className="block h-full rounded-full bg-green"
          style={{ width: `${score ?? 0}%` }}
        />
      </div>
    </div>
  );
}
