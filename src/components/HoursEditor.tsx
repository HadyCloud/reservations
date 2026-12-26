"use client";

import { useState } from "react";
import { WEEKDAYS, type WeekHours } from "@/lib/settings";
import { cx, inputClass } from "./ui";

const DAY_NAMES = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
/** Shrinks with the phone; on the narrowest ones, Chrome's clock icon would hide the end of the time. */
const timeClass = `${inputClass} w-[7.5rem] min-h-10 min-w-0 py-1 max-[22rem]:[&::-webkit-calendar-picker-indicator]:hidden`;

/** Opening hours per weekday (several services per day). Submits a JSON field named `name`. */
export function HoursEditor({ name, initial }: { name: string; initial: WeekHours }) {
  const [hours, setHours] = useState<WeekHours>(initial);
  const update = (day: number, fn: (w: WeekHours[0]) => WeekHours[0]) =>
    setHours((h) => ({ ...h, [day]: fn(h[day as keyof WeekHours]) }));

  return (
    <div className="space-y-2">
      <input type="hidden" name={name} value={JSON.stringify(hours)} />
      {WEEKDAYS.map((day) => {
        const windows = hours[day];
        return (
          <div
            key={day}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-2 sm:flex-nowrap"
          >
            <span className="w-24 shrink-0 text-sm font-semibold text-ink">{DAY_NAMES[day]}</span>
            {/* On a phone, the times take the whole line and shrink with it. */}
            <div
              className={cx(
                "flex min-w-0 flex-1 flex-wrap items-center gap-2",
                windows.length > 0 && "basis-full sm:basis-0",
              )}
            >
              {windows.length === 0 && <span className="text-sm text-muted">Fermé</span>}
              {windows.map((w, i) => (
                <span key={i} className="flex min-w-0 items-center gap-1">
                  <input
                    type="time"
                    aria-label={`${DAY_NAMES[day]}, service ${i + 1}, ouverture`}
                    className={timeClass}
                    value={w.open}
                    step={900}
                    onChange={(e) =>
                      update(day, (ws) => ws.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)))
                    }
                  />
                  <span aria-hidden="true">–</span>
                  <input
                    type="time"
                    aria-label={`${DAY_NAMES[day]}, service ${i + 1}, fermeture`}
                    className={timeClass}
                    value={w.close}
                    step={900}
                    onChange={(e) =>
                      update(day, (ws) => ws.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)))
                    }
                  />
                  <button
                    type="button"
                    className="rounded-lg px-2 py-1 text-muted hover:bg-surface-3"
                    aria-label={`Supprimer le service ${i + 1} du ${DAY_NAMES[day]}`}
                    onClick={() => update(day, (ws) => ws.filter((_, j) => j !== i))}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-1">
              {windows.length < 4 && (
                <button
                  type="button"
                  className="rounded-lg px-2 py-1 text-sm font-semibold text-ink-2 hover:bg-surface-3"
                  onClick={() =>
                    update(day, (ws) => [
                      ...ws,
                      ws.length ? { open: "19:00", close: "23:00" } : { open: "12:00", close: "15:00" },
                    ])
                  }
                >
                  + Service
                </button>
              )}
              {day !== 1 && (
                <button
                  type="button"
                  className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-surface-3"
                  title="Copier les horaires du lundi"
                  onClick={() => update(day, () => hours[1].map((w) => ({ ...w })))}
                >
                  = lundi
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
