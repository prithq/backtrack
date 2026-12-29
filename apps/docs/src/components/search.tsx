"use client";

import Link from "next/link";
import { Search as Lens, X, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Entry = { title: string; section: string; href: string; text: string };
let index: Entry[] | undefined;

export function Search({ hero = false }: { hero?: boolean }) {
  const modal = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [entries, setEntries] = useState(index);
  const [query, setQuery] = useState("");
  const [error, setError] = useState(false);
  const [active, setActive] = useState(0);
  function open() {
    modal.current?.showModal();
    field.current?.focus();
    setError(false);
    if (!index)
      fetch("/search.json")
        .then((r) => {
          if (!r.ok) throw Error();
          return r.json();
        })
        .then((data: Entry[]) => {
          index = data;
          setEntries(data);
        })
        .catch(() => setError(true));
    else setEntries(index);
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!document.querySelector("dialog[open]")) open();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const words = query.toLowerCase().trim().split(/\s+/);
  const hits = (entries ?? [])
    .filter((e) => words.every((w) => e.text.includes(w)))
    .sort((a, b) => score(b) - score(a));
  function score(e: Entry) {
    return words.filter((w) => e.title.toLowerCase().includes(w)).length;
  }
  return (
    <>
      <button
        className={"search " + (hero ? "hero-search" : "")}
        onClick={open}
        aria-label="Search documentation"
        aria-haspopup="dialog"
      >
        <Lens size={18} />
        <span>Search documentation</span>
        <kbd>⌘ K</kbd>
      </button>
      <dialog
        ref={modal}
        aria-label="Search documentation"
        className="finder"
        onClose={() => {
          setQuery("");
          setActive(0);
        }}
      >
        <div className="flex items-center gap-3 p-4">
          <Lens size={20} />
          <input
            ref={field}
            className="min-w-0 flex-1"
            aria-label="Search articles"
            placeholder="Search documentation"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              modal.current?.querySelector("ol")?.scrollTo(0, 0);
            }}
            onKeyDown={(e) => {
              if (!hits.length) return;
              if (e.key === "Enter")
                modal.current?.querySelectorAll("a")[active]?.click();
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const n =
                  (active + (e.key === "ArrowDown" ? 1 : -1) + hits.length) %
                  hits.length;
                setActive(n);
                const link = modal.current?.querySelectorAll("a")[n];
                link?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <button
            aria-label="Close search"
            onClick={() => modal.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <p className="px-4 pb-3 text-sm text-muted" role="status">
          {error
            ? "Search unavailable. Close and try again."
            : !entries
              ? "Loading articles…"
              : !hits.length
                ? "No matches. Try a shorter phrase."
                : hits.length + " results · " + hits[active]?.title}
        </p>
        <ol>
          {hits.map((hit, i) => (
            <li key={hit.href}>
              <Link
                href={hit.href}
                data-selected={active === i}
                onFocus={() => setActive(i)}
                onClick={() => modal.current?.close()}
              >
                <div>
                  <small>{hit.section}</small>
                  {hit.title}
                </div>
                <ArrowRight size={16} />
              </Link>
            </li>
          ))}
        </ol>
      </dialog>
    </>
  );
}
