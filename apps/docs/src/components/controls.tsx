"use client";
import { useRef, useState } from "react";
import { Menu, X, Copy, Check } from "lucide-react";

export function MenuButton({ children }: { children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        className="menu"
        aria-label="Open navigation"
        onClick={() => dialog.current?.showModal()}
      >
        <Menu size={21} />
      </button>
      <dialog
        className="drawer"
        aria-label="Documentation navigation"
        ref={dialog}
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest("a,button")
          )
            dialog.current?.close();
        }}
      >
        <button aria-label="Close navigation">
          <X size={20} />
        </button>
        {children}
      </dialog>
    </>
  );
}

export function CopyButton() {
  const [state, set] = useState("Copy code");
  return (
    <button
      className="copy"
      aria-label={state}
      title={state}
      onClick={async (event) => {
        const code = event.currentTarget.parentElement?.querySelector("code");
        if (!code) return;
        try {
          await navigator.clipboard.writeText(code.textContent);
          set("Copied");
        } catch {
          set("Select code to copy manually");
        }
        setTimeout(() => set("Copy code"), 2500);
      }}
    >
      {state === "Copied" ? <Check size={16} /> : <Copy size={16} />}
      <span
        role="status"
        className={state.startsWith("Select") ? "" : "sr-only"}
      >
        {state}
      </span>
    </button>
  );
}
