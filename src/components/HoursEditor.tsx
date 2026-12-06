"use client";

import { useState } from "react";
import { WEEKDAYS, type WeekHours } from "@/lib/settings";
import { inputClass } from "./ui";

const DAY_NAMES = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];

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
            className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 p-2 sm:flex-nowrap"
          >
            <span className="w-24 shrink-0 text-sm font-semibold text-stone-800">{DAY_NAMES[day]}</span>
            <div className="flex flex-1 flex-wrap items-center gap-2">
              {windows.length === 0 && <span className="text-sm text-stone-500">Fermé</span>}
              {windows.map((w, i) => (
                <span key={i} className="flex items-center gap-1">
                  <input
                    type="time"
                    aria-label={`${DAY_NAMES[day]}, service ${i + 1}, ouverture`}
                    className={`${inputClass} w-[7.5rem] min-h-10 py-1`}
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
                    className={`${inputClass} w-[7.5rem] min-h-10 py-1`}
                    value={w.close}
                    step={900}
                    onChange={(e) =>
                      update(day, (ws) => ws.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)))
                    }
                  />
                  <button
                    type="button"
                    className="rounded-lg px-2 py-1 text-stone-500 hover:bg-stone-100"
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
                  className="rounded-lg px-2 py-1 text-sm font-semibold text-stone-700 hover:bg-stone-100"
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
                  className="rounded-lg px-2 py-1 text-xs text-stone-500 hover:bg-stone-100"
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
