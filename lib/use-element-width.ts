"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Below this width (36rem, Tailwind's `@xl` container size) a panel is laid out like a phone, whatever the window: a phone, and also the practice
 * workspace's narrow form column on a computer (T-308).
 */
export const NARROW_PANEL_PX = 576;

/** Whether a measured width is narrow; `null` (not measured yet, or on the server) is not, so the full layout renders first. */
export function isNarrowWidth(width: number | null): boolean {
  return width !== null && width < NARROW_PANEL_PX;
}

/** An element's own width, kept up to date with a ResizeObserver (`null` until it is measured). */
export function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? null));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}
