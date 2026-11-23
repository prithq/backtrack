interface SparklineProps {
  values: number[];
  direction?: "good" | "bad" | "flat";
  width?: number;
  height?: number;
  className?: string;
}

/**
 * A sparkline is supporting evidence for a number that is already written out.
 * It is hidden from assistive technology on purpose: the value and the change
 * are the accessible content.
 */
export function Sparkline({
  values,
  direction = "good",
  width = 92,
  height = 26,
  className = ""
}: SparklineProps) {
  if (values.length < 2) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const pad = 3;

  const points = values.map((value, index) => {
    const x = pad + (index / (values.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (value - min) / range) * (height - pad * 2);
    return { x, y };
  });

  const d = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(" ");
  const last = points[points.length - 1]!;
  const color =
    direction === "good" ? "var(--color-green)" : direction === "bad" ? "var(--color-amber)" : "var(--color-ink-muted)";

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d={d}
        stroke={color}
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={last.x} cy={last.y} r="1.8" fill={color} />
    </svg>
  );
}
