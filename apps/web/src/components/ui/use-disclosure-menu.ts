import { useEffect, useRef, useState } from "react";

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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menu.open) closeMenu(menu);
    };

    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    menu.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      menu.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return { detailsRef, open, setOpen };
}
