"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Measures a container so SVG text stays at a real pixel size instead of being
 * scaled by a viewBox. Returns 0 on the server and during the first paint.
 */
export function useMeasuredWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });

    observer.observe(element);
    setWidth(element.getBoundingClientRect().width);

    return () => observer.disconnect();
  }, []);

  return [ref, width || fallback] as const;
}
