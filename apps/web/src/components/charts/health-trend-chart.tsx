"use client";

import type { CSSProperties } from "react";

import type { HealthHistoryPoint } from "@/lib/api/types";
import { linePath, type Point } from "@/lib/chart";
import { useMeasuredWidth } from "@/lib/use-measured-width";

interface HealthTrendProps {
  points: HealthHistoryPoint[];
  tone?: "paper" | "ink";
  height?: number;
  marker?: { index: number; label: string };
}

export function HealthTrendChart({
  points,
  tone = "paper",
  height = 190,
  marker
}: HealthTrendProps) {
  const [ref, width] = useMeasuredWidth<HTMLDivElement>(720);
  const margin = { top: 24, right: 14, bottom: 26, left: 30 };
  const innerWidth = Math.max(10, width - margin.left - margin.right);
  const innerHeight = height - margin.top - margin.bottom;

  const lowest = points.length > 0 ? Math.min(...points.map((point) => point.score)) : 0;
  // A 0–100 chart flattens a healthy repository into a straight line. When every
  // point clears the low band, focus the axis on 40–100 and label it explicitly.
  const axisFloor = lowest >= 45 ? 40 : 0;
  const axisSpan = 100 - axisFloor;
  const ticks = axisFloor === 40 ? [40, 55, 70, 85, 100] : [0, 25, 50, 75, 100];

  const x = (index: number): number =>
    points.length <= 1 ? margin.left + innerWidth / 2 : margin.left + (index / (points.length - 1)) * innerWidth;
  const y = (score: number): number =>
    margin.top + (1 - (score - axisFloor) / axisSpan) * innerHeight;

  const coordinates: Point[] = points.map((point, index) => ({
    x: x(index),
    y: y(point.score)
  }));

  const last = points[points.length - 1];
  const first = points[0];

  const ink = tone === "ink";
  const lineColor = ink ? "var(--color-blue-muted)" : "var(--color-blue)";
  const gridColor = ink ? "var(--color-spine-rule)" : "var(--color-rule)";
  const axisColor = ink ? "#93a0b0" : "var(--color-ink-muted)";

  const labelStep = width < 420 ? Math.max(1, Math.ceil(points.length / 4)) : Math.max(1, Math.ceil(points.length / 6));

  const description = last
    ? `Health index from ${first?.score ?? 0} on ${first?.label ?? ""} to ${last.score} on ${last.label}. Vertical axis ${axisFloor} to 100.`
    : "No health history.";

  return (
    <div ref={ref} className="relative w-full min-w-0" style={{ height }}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={description}
        className="absolute inset-0 block"
      >
        <rect
          x={margin.left}
          y={y(80)}
          width={innerWidth}
          height={y(60) - y(80)}
          fill="var(--color-green)"
          opacity={ink ? 0.12 : 0.07}
        />

        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={margin.left}
              x2={margin.left + innerWidth}
              y1={y(tick)}
              y2={y(tick)}
              stroke={gridColor}
              strokeWidth={tick === axisFloor || tick === 100 ? 1 : 0.75}
              strokeDasharray={tick !== axisFloor && tick !== 100 ? "2 4" : undefined}
            />
            <text
              x={margin.left - 8}
              y={y(tick) + 3.5}
              textAnchor="end"
              fontSize={10}
              fill={axisColor}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {tick}
            </text>
          </g>
        ))}

        {marker && points[marker.index] ? (
          <g>
            <line
              x1={x(marker.index)}
              x2={x(marker.index)}
              y1={margin.top}
              y2={margin.top + innerHeight}
              stroke={axisColor}
              strokeWidth={0.75}
              strokeDasharray="3 4"
              opacity={0.6}
            />
            {width > 520 ? (
              <text
                x={x(marker.index) + 5}
                y={margin.top - 8}
                fontSize={10}
                fill={axisColor}
              >
                {marker.label}
              </text>
            ) : null}
          </g>
        ) : null}

        <path
          d={linePath(coordinates)}
          fill="none"
          stroke={lineColor}
          strokeWidth={1.75}
          strokeLinejoin="round"
          strokeLinecap="round"
          className="chart-line"
          style={{ "--draw-length": "900" } as CSSProperties}
        />

        {coordinates.map((point, index) => {
          const isLast = index === coordinates.length - 1;
          return (
            <circle
              key={index}
              cx={point.x}
              cy={point.y}
              r={isLast ? 3.4 : 2.1}
              fill={isLast ? lineColor : ink ? "var(--color-ink)" : "var(--color-paper)"}
              stroke={lineColor}
              strokeWidth={isLast ? 0 : 1.4}
              className="chart-point"
            />
          );
        })}

        {last ? (
          <text
            x={Math.min(x(points.length - 1), width - 20)}
            y={y(last.score) - 11}
            textAnchor="end"
            fontSize={11}
            fontWeight={500}
            fill={ink ? "var(--color-ink-invert)" : "var(--color-ink)"}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {last.score}
          </text>
        ) : null}

        {points.map((point, index) => {
          const isLast = index === points.length - 1;
          const distanceToLast = points.length - 1 - index;
          const show = isLast || (index % labelStep === 0 && distanceToLast >= labelStep);
          if (!show) return null;
          return (
            <text
              key={point.label}
              x={x(index)}
              y={height - 6}
              textAnchor={isLast ? "end" : index === 0 ? "start" : "middle"}
              fontSize={10}
              fill={axisColor}
            >
              {point.label}
            </text>
          );
        })}
      </svg>
    </div>
  );
}
