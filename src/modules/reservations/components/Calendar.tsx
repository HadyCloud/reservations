import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { cx } from "@/core/components/ui";
import { formatDate } from "@/core/time";

const DAYS = ["L", "M", "M", "J", "V", "S", "D"];

function shiftMonth(month: string, delta: number): string {
  const [y = 2026, m = 1] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Month grid; days with bookings get a dot (amber if a request is waiting), special nights ("Open Wings") a
 * golden mark in the corner.
 */
export function Calendar({
  month,
  selected,
  today,
  busy,
  special,
  hrefFor,
}: {
  month: string; // YYYY-MM
  selected: string | null;
  today: string;
  busy: Map<string, { covers: number; pending: number }>;
  special?: { label: string; dates: Set<string> };
  hrefFor: (params: { date?: string; month?: string }) => string;
}) {
  const [y = 2026, m = 1] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7; // Monday first
  const label = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    first,
  );
  const cells: (string | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <Link
          href={hrefFor({ month: shiftMonth(month, -1) })}
          className="grid size-8 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-3 hover:text-ink"
          aria-label="Mois précédent"
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
        </Link>
        <p className="font-display text-base font-semibold capitalize text-ink">{label}</p>
        <Link
          href={hrefFor({ month: shiftMonth(month, 1) })}
          className="grid size-8 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-3 hover:text-ink"
          aria-label="Mois suivant"
        >
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {DAYS.map((d, i) => (
          <span key={i} className="py-1 font-semibold text-muted">
            {d}
          </span>
        ))}
        {cells.map((date, i) => {
          if (!date) return <span key={i} />;
          const info = busy.get(date);
          const isSpecial = special?.dates.has(date) ?? false;
          return (
            <Link
              key={date}
              href={hrefFor({ date })}
              aria-current={date === selected ? "date" : undefined}
              aria-label={`${formatDate(date, "fr", { weekday: "long", day: "numeric", month: "long", year: undefined })}${isSpecial ? `, ${special?.label}` : ""}${info ? `, ${info.covers} couverts${info.pending ? `, ${info.pending} en attente` : ""}` : ""}`}
              className={cx(
                "relative flex aspect-square flex-col items-center justify-center rounded-lg text-[0.8rem] tabular-nums transition-colors",
                date === selected
                  ? "bg-brand font-bold text-on-brand shadow-[0_6px_14px_-8px_var(--brand)]"
                  : "hover:bg-surface-3",
                date === today &&
                  date !== selected &&
                  "font-bold text-brand-ink ring-1 ring-brand-ink ring-inset",
                date < today && date !== selected && "text-muted",
              )}
            >
              {Number(date.slice(8))}
              {isSpecial && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 size-1.5 rotate-45 rounded-[1px] bg-gold ring-1 ring-gold-ink/25"
                />
              )}
              {info && (
                <span
                  aria-hidden="true"
                  className={cx(
                    "absolute bottom-1 size-1.5 rounded-full",
                    info.pending ? "bg-warn" : date === selected ? "bg-white/90" : "bg-ok",
                  )}
                />
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
