import Link from "next/link";

export function Wordmark({
  href = "/",
  className = ""
}: {
  href?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={`group inline-flex items-center gap-2 rounded-xs ${className}`}
      aria-label="Backtrack home"
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M3.75 6.25h9.5a3.75 3.75 0 0 1 0 7.5H7"
          stroke="var(--color-ink)"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="m9.5 10.5-3.4 3.25L9.5 17"
          stroke="var(--color-ink)"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="3.75" cy="6.25" r="1.8" fill="var(--color-blue)" />
      </svg>
      <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
        Backtrack
      </span>
    </Link>
  );
}
