"use client";

import { CalendarDays } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { cx, iconButtonClass } from "@/core/components/ui";

/**
 * Calendar button next to the day title (phones and tablets: on large screens the calendar sits in the side
 * column). Opens the month under the title row (the nearest positioned ancestor); closes on a tap elsewhere
 * or Escape. Give it `key={date}` so that it closes once a day is picked.
 */
export function CalendarPopover({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const details = ref.current;
      if (details?.open && !details.contains(e.target as Node)) details.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const details = ref.current;
      if (e.key !== "Escape" || !details?.open) return;
      details.open = false;
      details.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <details ref={ref} className={cx("group", className)}>
      <summary
        aria-label="Calendrier"
        className={iconButtonClass(
          "cursor-pointer list-none group-open:border-brand-ink/30 group-open:bg-brand-soft group-open:text-brand-ink [&::-webkit-details-marker]:hidden",
        )}
      >
        <CalendarDays aria-hidden="true" />
      </summary>
      <div className="absolute inset-x-0 top-full z-30 mt-2">
        <div className="max-w-sm rounded-[1.25rem] border border-line bg-surface p-4 shadow-pop">
          {children}
        </div>
      </div>
    </details>
  );
}
