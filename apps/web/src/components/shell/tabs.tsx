"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

interface Tab {
  label: string;
  href: string;
  exact?: boolean;
}

export function Tabs({ items, label }: { items: Tab[]; label: string }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const nav = navRef.current;
    const active = activeRef.current;
    if (!nav || !active) return;

    // Keep the current tab visible on rotation without scrolling the page.
    const observer = new ResizeObserver(() => {
      const bounds = nav.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.left < bounds.left || tab.right > bounds.right) {
        nav.scrollLeft += tab.left - bounds.left + (tab.width - bounds.width) / 2;
      }
    });
    observer.observe(nav);
    observer.observe(active);
    return () => observer.disconnect();
  }, [pathname]);

  return (
    <nav
      ref={navRef}
      aria-label={label}
      className="scrollbar-none -mb-px -mx-4 overflow-x-auto bg-paper border-b border-rule px-4 sm:mx-0 sm:px-0"
    >
      <ul className="flex items-stretch gap-x-6 whitespace-nowrap">
        {items.map((item) => {
          const active = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <li key={item.href}>
              <Link
                ref={active ? activeRef : undefined}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative inline-flex min-h-11 items-center gap-1.5 text-sm transition-colors ${
                  active ? "font-medium text-ink" : "text-ink-muted hover:text-ink"
                }`}
              >
                {item.label}
                {active ? (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-blue"
                    aria-hidden="true"
                  />
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
