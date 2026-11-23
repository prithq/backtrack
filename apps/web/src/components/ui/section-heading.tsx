import type { ReactNode } from "react";

interface SectionHeadingProps {
  id?: string;
  title: string;
  description?: string;
  aside?: ReactNode;
  className?: string;
}

/**
 * The repeating structural device: a compact heading on a hairline. It carries
 * hierarchy without wrapping content in another card.
 */
export function SectionHeading({
  id,
  title,
  description,
  aside,
  className = ""
}: SectionHeadingProps) {
  return (
    <div className={`border-b border-rule pb-2.5 ${className}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1">
        <h2 id={id} className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          {title}
        </h2>
        {aside ? <div className="text-2xs text-ink-muted">{aside}</div> : null}
      </div>
      {description ? (
        <p className="mt-1.5 max-w-[76ch] text-xs leading-5 text-ink-soft">{description}</p>
      ) : null}
    </div>
  );
}
