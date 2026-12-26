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
