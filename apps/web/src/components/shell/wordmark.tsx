import Image from "next/image";
import Link from "next/link";
import logo from "@/app/landing/wordmark.png";

export function Wordmark({ href = "/", className = "" }: {
  href?: string;
  className?: string;
}) {
  return (
    <Link href={href} className={`brand ${className}`} aria-label="Backtrack home">
      <Image src={logo} alt="Backtrack" width={260} priority />
    </Link>
  );
}

export function BrandMark({ href }: { href: string }) {
  return (
    <Link href={href} aria-label="Backtrack home" className="grid size-10 shrink-0 place-items-center rounded-sm hover:bg-paper-inset">
      <svg viewBox="0 0 32 28" width="30" height="27" fill="currentColor" aria-hidden="true">
        <path d="M8 4H17L6 15Q5 17 7 19L10 22H14L18 26H8L0 19V11Z" />
        <g stroke="currentColor" strokeWidth="3.2" fill="none" strokeLinejoin="round">
          <path d="M25 7 13 16H17L25 21" />
          <circle cx="27" cy="5" r="3.3" />
          <circle cx="27" cy="23" r="3.3" />
        </g>
      </svg>
    </Link>
  );
}
