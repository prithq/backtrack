import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/icons";

export interface Crumb {
  label: string;
  href?: string;
}

interface PageHeaderProps {
  breadcrumbs: Crumb[];
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

export function PageHeader({
  breadcrumbs,
  title,
  description,
  meta,
  actions,
  children
}: PageHeaderProps) {
  return (
    <header className="page-heading enter relative z-20 pt-5 sm:pt-6">
      <nav aria-label="Breadcrumb" className={breadcrumbs.length < 3 ? "sr-only focus-within:not-sr-only" : ""}>
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-2xs text-ink-muted">
          {breadcrumbs.map((crumb, index) => {
            const last = index === breadcrumbs.length - 1;
            return (
              <li key={`${crumb.label}-${index}`} className="flex items-center gap-1.5">
                {index > 0 ? (
                  <span aria-hidden="true" className="text-rule-strong">
                    /
                  </span>
                ) : null}
                {crumb.href && !last ? (
                  <Link
                    href={crumb.href}
                    className="rounded-xs transition-colors hover:text-blue hover:underline"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    className={last ? "text-ink-soft" : ""}
                    aria-current={last ? "page" : undefined}
                  >
                    {crumb.label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
        <div className="min-w-0">
          <h1 className="font-display text-[31px] font-[530] leading-[1.08] tracking-[-0.058em] text-ink sm:text-[38px]">
            {title}
          </h1>
          {description ? (
            <p className="mt-1.5 max-w-[70ch] text-base leading-6 text-ink-muted">{description}</p>
          ) : null}
          {meta ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">{meta}</div>
          ) : null}
        </div>
        {actions ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>

      {children}
    </header>
  );
}

export function MetaItem({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-2xs text-ink-muted">{children}</span>
  );
}

export function LanguageDot({ language }: { language: string }) {
  const colors: Record<string, string> = {
    TypeScript: "bg-[#3178c6]",
    Rust: "bg-[#dea584]",
    Python: "bg-[#3572a5]",
    Go: "bg-[#00add8]",
    MDX: "bg-[#fcb32c]"
  };
  return (
    <span
      className={`size-2 rounded-full ${colors[language] ?? "bg-ink-muted"}`}
      aria-hidden="true"
    />
  );
}

export function BranchMeta({ branch }: { branch: string }) {
  return (
    <MetaItem>
      <Icon name="branch" size={13} />
      <span className="font-mono text-2xs">{branch}</span>
    </MetaItem>
  );
}
