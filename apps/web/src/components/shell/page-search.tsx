"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import type { NavItem } from "@/lib/navigation";

export function PageSearch({ pages }: { pages: NavItem[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const results = pages.filter((page) =>
    page.label.toLowerCase().includes(query.trim().toLowerCase())
  );

  function open() {
    dialog.current?.showModal();
    input.current?.focus();
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  return (
    <>
      <button
        onClick={open}
        aria-label="Search pages"
        aria-haspopup="dialog"
        className="flex h-10 min-w-0 items-center gap-2 rounded-[11px] border border-rule px-3 text-sm text-ink-muted hover:bg-paper-inset w-full max-w-[490px] whitespace-nowrap sm:bg-paper-sunk sm:px-3"
      >
        <Icon name="search" size={17} />
        <span className="truncate">
          Search
          <span className="hidden sm:inline"> workspace pages</span>…
        </span>
        <kbd className="ml-auto hidden font-mono text-[11px] sm:inline">
          Ctrl / ⌘ K
        </kbd>
      </button>
      <dialog
        ref={dialog}
        aria-label="Search pages"
        onClose={() => setQuery("")}
        className="fixed inset-0 m-auto max-h-[80dvh] w-[min(92vw,460px)] rounded-lg bg-paper p-3 shadow-xl backdrop:bg-black/25"
      >
        <div className="flex items-center gap-2 border-b border-rule px-2 pb-2">
          <Icon name="search" />
          <input
            ref={input}
            aria-label="Page name"
            placeholder="Search workspace pages"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              // Closing the modal restores focus to its opener. Don't let
              // the same Enter keystroke activate that button again.
              e.preventDefault();
              dialog.current?.querySelector("a")?.click();
            }}
            className="min-w-0 flex-1 rounded-sm p-2"
          />
          <button
            aria-label="Close search"
            className="p-2"
            onClick={() => dialog.current?.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="mt-2 max-h-[55dvh] overflow-y-auto p-1">
          {results.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              prefetch={false}
              onClick={() => dialog.current?.close()}
              className="flex items-center gap-3 rounded-sm p-2.5 text-sm hover:bg-paper-inset focus:bg-paper-inset"
            >
              <Icon name={page.icon} size={17} />
              {page.label}
            </Link>
          ))}
          {!results.length && (
            <p role="status" className="p-4 text-sm text-ink-muted">
              No matching pages.
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
