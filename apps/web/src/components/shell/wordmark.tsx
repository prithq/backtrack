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
      <svg className="size-8 shrink-0 rounded-md bg-ink p-1.5 text-paper" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M21 5H10a7 7 0 0 0 0 14h10m-5-5 5 5-5 4M21 12H10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-xl font-semibold tracking-[-0.05em] text-ink">
        Backtrack
      </span>
    </Link>
  );
}
