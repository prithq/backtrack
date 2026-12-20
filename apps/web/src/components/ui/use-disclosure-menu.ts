import { type ComponentPropsWithRef, useEffect, useRef, useState } from "react";

export function closeMenu(menu: HTMLDetailsElement | null) {
  if (!menu) return;
  menu.open = false;
  menu.querySelector("summary")?.focus();
}

export function useDisclosureMenu() {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const menu = detailsRef.current;
    if (!open || !menu) return;

    const dismissOutside = (event: Event) => {
      if (!menu.contains(event.target as Node)) menu.open = false;
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [open]);

  // Native toggle is asynchronous. Handle Escape even before the first toggle.
  const menuProps: ComponentPropsWithRef<"details"> = {
    ref: detailsRef,
    onToggle: (event) => setOpen(event.currentTarget.open),
    onKeyDown: (event) => {
      if (event.key === "Escape" && event.currentTarget.open) {
        event.preventDefault();
        closeMenu(event.currentTarget);
      }
    }
  };

  return { menuProps, open };
}
