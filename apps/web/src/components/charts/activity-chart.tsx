"use client";

import type { CSSProperties } from "react";

import { areaPath, linePath, niceMax, type Point } from "@/lib/chart";
import { useMeasuredWidth } from "@/lib/use-measured-width";
import type { ActivitySeries } from "@/lib/view";

interface ActivityChartProps {
  data: ActivitySeries;
  height?: number;
}

export function ActivityChart({ data, height = 250 }: ActivityChartProps) {
  const [ref, width] = useMeasuredWidth<HTMLDivElement>(760);
  const margin = { top: 18, right: 16, bottom: 28, left: 40 };
  const innerWidth = Math.max(10, width - margin.left - margin.right);
  const innerHeight = height - margin.top - margin.bottom;

  const max = niceMax(Math.max(...data.opened, ...data.closed) + 2);
  const x = (index: number): number =>
    data.weeks.length <= 1
      ? margin.left + innerWidth / 2
      : margin.left + (index / (data.weeks.length - 1)) * innerWidth;
  const y = (value: number): number => margin.top + (1 - value / max) * innerHeight;

  const opened: Point[] = data.opened.map((value, index) => ({ x: x(index), y: y(value) }));
  const closed: Point[] = data.closed.map((value, index) => ({ x: x(index), y: y(value) }));

  const tickStep = max <= 20 ? 5 : max <= 50 ? 10 : 25;
  const ticks = Array.from({ length: Math.floor(max / tickStep) + 1 }, (_, index) => index * tickStep);
  const labelStep = width < 340 ? 5 : width < 460 ? 3 : 2;

  const lastClosed = data.closed[data.closed.length - 1] ?? 0;
  const lastOpened = data.opened[data.opened.length - 1] ?? 0;

  return (
    <div ref={ref} className="w-full min-w-0">
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-2xs text-ink-soft">
        <span className="inline-flex items-center gap-2">
          <svg width="22" height="8" aria-hidden="true">
            <line x1="0" y1="4" x2="22" y2="4" stroke="var(--color-blue)" strokeWidth="1.6" />
          </svg>
          Opened
        </span>
        <span className="inline-flex items-center gap-2">
          <svg width="22" height="8" aria-hidden="true">
            <line
              x1="0"
              y1="4"
              x2="22"
              y2="4"
              stroke="var(--color-green)"
              strokeWidth="1.6"
              strokeDasharray="4 4"
            />
          </svg>
          Closed
        </span>
        <span className="ml-auto text-ink-muted">
          {data.eventCount} recent events · weekly
        </span>
      </div>

      <div className="relative w-full" style={{ height }}>
        <svg
        width={width}
        height={height}
        role="img"
        aria-label={`Issues opened and closed per week for ${data.weeks.length} weeks. The latest week had ${lastOpened} opened and ${lastClosed} closed.`}
        className="absolute inset-0 block"
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={margin.left}
              x2={margin.left + innerWidth}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--color-rule)"
              strokeWidth={tick === 0 ? 1 : 0.75}
            />
            <text
              x={margin.left - 8}
              y={y(tick) + 3.5}
              textAnchor="end"
              fontSize={14}
              fill="var(--color-ink-muted)"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {tick}
            </text>
          </g>
        ))}

        <path
          d={areaPath(closed, margin.top + innerHeight)}
          fill="var(--color-green)"
          fillOpacity={0.08}
          className="chart-area"
        />

        {data.release && data.weeks[data.release.index] ? (
          <g>
            <line
              x1={x(data.release.index)}
              x2={x(data.release.index)}
              y1={margin.top}
              y2={margin.top + innerHeight}
              stroke="var(--color-rule-strong)"
              strokeWidth={0.75}
              strokeDasharray="3 4"
            />
            {width > 560 ? (
              <text
                x={x(data.release.index) + 5}
                y={margin.top - 5}
                fontSize={14}
                fill="var(--color-ink-muted)"
              >
                {data.release.label} released
              </text>
            ) : null}
          </g>
        ) : null}

        <path
          d={linePath(opened)}
          fill="none"
          stroke="var(--color-blue)"
          strokeWidth={1.75}
          strokeLinejoin="round"
          strokeLinecap="round"
          className="chart-line"
          style={{ "--draw-length": "1200" } as CSSProperties}
        />

        <path
          d={linePath(closed)}
          fill="none"
          stroke="var(--color-green)"
          strokeWidth={1.75}
          strokeDasharray="4 4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {opened.map((point, index) => (
          <circle
            key={`o-${index}`}
            cx={point.x}
            cy={point.y}
            r={2}
            fill="var(--color-paper)"
            stroke="var(--color-blue)"
            strokeWidth={1.4}
            className="chart-point"
          />
        ))}
        {closed.map((point, index) => (
          <circle
            key={`c-${index}`}
            cx={point.x}
            cy={point.y}
            r={2}
            fill="var(--color-paper)"
            stroke="var(--color-green)"
            strokeWidth={1.4}
            className="chart-point"
          />
        ))}

        {data.weeks.map((week, index) => {
          const isLast = index === data.weeks.length - 1;
          const distanceToLast = data.weeks.length - 1 - index;
          if (!isLast && (index % labelStep !== 0 || distanceToLast < labelStep)) return null;
          return (
            <text
              key={week}
              x={x(index)}
              y={height - 6}
              textAnchor={isLast ? "end" : index === 0 ? "start" : "middle"}
              fontSize={14}
              fill="var(--color-ink-muted)"
            >
              {week}
            </text>
          );
        })}
        </svg>
      </div>
    </div>
  );
}
