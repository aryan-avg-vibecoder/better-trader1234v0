"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Wraps a grid of `.spotlight` cards; tracks the pointer per-card so each
 * card gets a cursor-following glow + gradient border (see globals.css).
 */
export function SpotlightGroup({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  function onMove(e: React.PointerEvent) {
    if (e.pointerType !== "mouse") return;
    const root = ref.current;
    if (!root) return;
    for (const card of root.querySelectorAll<HTMLElement>(".spotlight")) {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - r.left}px`);
      card.style.setProperty("--my", `${e.clientY - r.top}px`);
    }
  }

  return (
    <div ref={ref} onPointerMove={onMove} className={cn("spotlight-group", className)}>
      {children}
    </div>
  );
}
