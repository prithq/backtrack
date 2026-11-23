import type { ReactNode } from "react";

type Tone = "neutral" | "green" | "amber" | "rust" | "ink" | "blue" | "purple";

const toneStyles: Record<Tone, string> = {
  neutral: "border-rule bg-paper-sunk text-ink-soft",
  green: "border-green/25 bg-green-soft text-green-deep",
  amber: "border-amber/25 bg-amber-soft text-amber",
  rust: "border-rust/25 bg-rust-soft text-rust",
  blue: "border-blue/25 bg-blue-soft text-blue-deep",
  purple: "border-purple/25 bg-purple-soft text-purple",
  ink: "border-ink bg-ink text-paper"
};

export function Tag({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium leading-4 ${toneStyles[tone]}`}
    >
      {children}
    </span>
  );
}

const dotStyles: Record<Tone, string> = {
  neutral: "bg-ink-faint",
  green: "bg-green",
  amber: "bg-amber",
  rust: "bg-rust",
  blue: "bg-blue",
  purple: "bg-purple",
  ink: "bg-ink"
};

export function Status({
  children,
  tone = "neutral",
  pulse = false
}: {
  children: ReactNode;
  tone?: Tone;
  pulse?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
      <span className="relative flex size-1.5">
        {pulse ? (
          <span
            className={`absolute inline-flex size-full animate-ping rounded-full opacity-40 ${dotStyles[tone]}`}
          />
        ) : null}
        <span className={`relative inline-flex size-1.5 rounded-full ${dotStyles[tone]}`} />
      </span>
      {children}
    </span>
  );
}
