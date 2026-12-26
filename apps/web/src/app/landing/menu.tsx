"use client";
import { useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Brand, Start } from "./elements";
export function Navigation() {
  const [open, set] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <nav
      aria-label="Main"
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          set(false);
          toggle.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) set(false);
      }}
      onClick={(e) => {
        if ((e.target as Element).closest("a")) set(false);
      }}
    >
      <Brand />
      <button
        ref={toggle}
        aria-label="Navigation menu"
        aria-expanded={open}
        aria-controls="links"
        onClick={() => set(!open)}
      >
        <Icon name={open ? "close" : "menu"} />
      </button>
      <div id="links" data-open={open}>
        <a href="#product">Product</a>
        <a href="#workflow">How it works</a>
        <a href="#source">Open source</a>
        <a href="#faq">FAQ</a>
        <a href="/sign-in">Sign in</a>
      </div>
      <Start />
    </nav>
  );
}
