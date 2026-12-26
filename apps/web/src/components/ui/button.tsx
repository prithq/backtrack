import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex max-w-full text-center select-none items-center justify-center gap-1.5 rounded-sm border font-[550] transition-[background-color,border-color,color,box-shadow] duration-150 disabled:pointer-events-none disabled:opacity-50";

const variants: Record<Variant, string> = {
  primary:
    "border-blue bg-blue text-paper hover:border-blue-deep hover:bg-blue-deep hover:shadow-sm",
  accent:
    "border-blue bg-blue text-paper hover:border-blue-deep hover:bg-blue-deep hover:shadow-sm",
  secondary:
    "border-rule bg-paper text-ink hover:border-rule-strong hover:bg-paper-sunk",
  ghost: "border-transparent text-ink-soft hover:bg-paper-sunk hover:text-ink",
  danger: "border-rust bg-rust text-paper hover:border-[#a40e26] hover:bg-[#a40e26]"
};

const sizes: Record<Size, string> = {
  sm: "min-h-9 px-2.5 py-1 text-xs",
  md: "min-h-10 px-3 py-1 text-xs",
  lg: "min-h-11 px-4 py-1 text-sm"
};

export function buttonClass({
  variant = "secondary",
  size = "md",
  className = ""
}: { variant?: Variant; size?: Size; className?: string } = {}): string {
  return `${base} ${variants[variant]} ${sizes[size]} ${className}`.trim();
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export function Button({ variant, size, className, type = "button", ...props }: ButtonProps) {
  return <button {...props} type={type} className={buttonClass({ variant, size, className })} />;
}

interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  variant?: Variant;
  size?: Size;
}

export function ButtonLink({
  href,
  variant,
  size,
  className,
  children,
  ...props
}: ButtonLinkProps) {
  return (
    <Link href={href} className={buttonClass({ variant, size, className })} {...props}>
      {children}
    </Link>
  );
}
