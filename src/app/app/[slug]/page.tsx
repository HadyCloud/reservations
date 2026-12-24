import {
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  Users,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AutoRefresh } from "@/core/components/AutoRefresh";
import { Badge, buttonClass, Card, cx, iconButtonClass, inputClass, Notice } from "@/core/components/ui";
import { db } from "@/core/env";
import { addDays, formatDate, formatTime, isDate, toMinutes, zonedNow } from "@/core/time";
import { Calendar } from "@/modules/reservations/components/Calendar";
import { CalendarPopover } from "@/modules/reservations/components/CalendarPopover";
import { formatPhone } from "@/modules/reservations/phone";
import {
  busyDays,
  listReservations,
  type ReservationWithCustomer,
  summarizeDay,
} from "@/modules/reservations/repo";
import { periodOf } from "@/modules/reservations/slots";
import { isSpecialDate, specialDates, specialHoursText, specialOn } from "@/modules/reservations/special";
import {
  displayStatus,
  FILTER_LABELS,
  FILTERS,
  type Filter,
  isFilter,
  matchesFilter,
  STATUS_LABELS,
} from "@/modules/reservations/status";
import { changeStatusAction } from "./actions";
import { PendingButtons } from "./StatusButtons";
import { clientServices } from "./services";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

/** Entry of the client's space: the bookings of the day, or the menu for a client without bookings. */
export default async function DayPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const { restaurant, menu } = await clientServices(slug);
  if (!restaurant) {
    if (menu) redirect(`/app/${slug}/carte`);
    return <Notice>Votre espace est en cours de préparation. Vous y retrouverez bientôt votre carte.</Notice>;
  }
  const now = zonedNow(new Date(), restaurant.timezone);
  const search = (sp.q ?? "").trim().slice(0, 60);
  const allDates = sp.date === "all" || Boolean(search);
  const date = !allDates && sp.date && isDate(sp.date) ? sp.date : now.date;
  const filter: Filter = isFilter(sp.f) ? sp.f : "all";
  const month = sp.m && /^\d{4}-\d{2}$/.test(sp.m) ? sp.m : (allDates ? now.date : date).slice(0, 7);
  const base = `/app/${slug}`;

  const href = (p: { date?: string; f?: Filter; month?: string; q?: string }) => {
    const q = new URLSearchParams();
    const d = p.date ?? (allDates ? "all" : date);
    if (d !== now.date) q.set("date", d);
    const f = p.f ?? filter;
    if (f !== "all") q.set("f", f);
    if (p.month) q.set("m", p.month);
    if (p.q) q.set("q", p.q);
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };

  const database = db();
  const specialSettings = restaurant.settings.special;
  const withSpecial = specialOn(restaurant.settings);
  const [rows, busy, monthSpecials, specialDay] = await Promise.all([
    listReservations(database, {
      restaurantId: restaurant.id,
      date: allDates ? null : date,
      filter: allDates ? filter : "all",
      search,
      now,
    }),
    busyDays(database, restaurant.id, month),
    // Special nights ("Open Wings"): marked in the calendar, announced on their day.
    withSpecial ? specialDates(database, restaurant.id, `${month}-01`, `${month}-31`) : [],
    withSpecial && !allDates ? isSpecialDate(database, restaurant.id, date) : false,
  ]);

  // One day: counts per tab come from the rows already loaded.
  const counts = Object.fromEntries(
    FILTERS.map((f) => [f, rows.filter((r) => matchesFilter(r, f, now)).length]),
  ) as Record<Filter, number>;
  const visible = allDates ? rows : rows.filter((r) => matchesFilter(r, filter, now));
  const services = allDates
    ? []
    : summarizeDay(
        date,
        restaurant.hours,
        rows
          .filter((r) => r.status === "pending" || r.status === "confirmed")
          .map((r) => ({ startMin: r.start_min, durationMin: r.duration_min, partySize: r.party_size })),
      );

  const dayLabel = formatDate(date, "fr", {
    year: date.slice(0, 4) === now.date.slice(0, 4) ? undefined : "numeric",
  });
  const calendar = (
    <Calendar
      month={month}
      selected={allDates ? null : date}
      today={now.date}
      busy={busy}
      special={withSpecial ? { label: specialSettings.label, dates: new Set(monthSpecials) } : undefined}
      hrefFor={(p) => (p.date ? href({ date: p.date }) : href({ month: p.month }))}
    />
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <AutoRefresh seconds={30} />
      <div className="min-w-0 space-y-4">
        {/* The day, with the calendar right next to it on phones (side column on large screens), and ‹ ›. */}
        <div className="relative flex items-center gap-2">
          {/* Inline title, so that the calendar button follows the date's last word even on two lines. */}
          <div className="min-w-0 flex-1">
            <h1 className="inline font-display text-[1.1875rem] font-semibold leading-tight tracking-tight text-ink sm:text-3xl">
              {allDates ? (search ? `Recherche : « ${search} »` : "Toutes les dates") : capitalize(dayLabel)}
            </h1>
            <CalendarPopover
              key={allDates ? "all" : date}
              className="ml-1.5 inline-block align-middle sm:ml-2 lg:hidden"
            >
              {calendar}
            </CalendarPopover>
          </div>
          {!allDates && (
            <div className="flex shrink-0 gap-1 sm:gap-2">
              <Link
                href={href({ date: addDays(date, -1) })}
                className={iconButtonClass()}
                aria-label="Jour précédent"
              >
                <ChevronLeft aria-hidden="true" />
              </Link>
              <Link
                href={href({ date: addDays(date, 1) })}
                className={iconButtonClass()}
                aria-label="Jour suivant"
              >
                <ChevronRight aria-hidden="true" />
              </Link>
            </div>
          )}
        </div>

        {specialDay && (
          <p className="inline-flex items-center gap-2 rounded-full bg-gold/30 px-3 py-1 text-sm font-semibold text-gold-ink ring-1 ring-gold ring-inset">
            <Sparkles aria-hidden="true" className="size-4" />
            {specialSettings.label} · {specialHoursText(specialSettings, "fr")}
          </p>
        )}

        <search>
          <form action={base} className="flex gap-2">
            <label htmlFor="q" className="sr-only">
              Rechercher un client
            </label>
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
              />
              <input
                id="q"
                name="q"
                defaultValue={search}
                placeholder="Rechercher un nom ou un téléphone"
                className={cx(inputClass, "pl-9")}
              />
            </div>
            <button type="submit" className={buttonClass("secondary")}>
              Rechercher
            </button>
          </form>
        </search>

        {services.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {services.map((s) => {
              const ratio = s.peak / restaurant.capacity;
              const PeriodIcon = periodOf(toMinutes(s.open)) === "lunch" ? Sun : Moon;
              return (
                <Card key={s.label} className="p-4!">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-sm font-semibold text-ink-2">
                      <span className="grid size-7 place-items-center rounded-lg bg-brand-soft text-brand-ink">
                        <PeriodIcon aria-hidden="true" className="size-4" />
                      </span>
                      {s.label} · {formatTime(s.open, "fr")}–{formatTime(s.close, "fr")}
                    </p>
                    <p className="text-sm text-muted">{s.covers} couverts réservés</p>
                  </div>
                  <p className="mt-2 text-[1.75rem] leading-none font-bold tracking-tight tabular-nums text-ink">
                    {s.peak}
                    <span className="text-base font-semibold text-muted">/{restaurant.capacity}</span>
                    <span className="ml-2 text-xs font-semibold tracking-normal text-muted">
                      au plus fort
                    </span>
                  </p>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
                    <div
                      className={cx(
                        "h-full rounded-full bg-linear-to-r",
                        ratio >= 1
                          ? "from-bad/70 to-bad"
                          : ratio >= 0.8
                            ? "from-warn/70 to-warn"
                            : "from-ok/70 to-ok",
                      )}
                      style={{ width: `${Math.min(100, Math.round(ratio * 100))}%` }}
                    />
                  </div>
                </Card>
              );
            })}
          </div>
        )}
        {!allDates && services.length === 0 && (
          <p className="text-sm text-muted">Restaurant fermé ce jour-là (d&apos;après les horaires).</p>
        )}

        <nav aria-label="Filtrer les réservations" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5">
          {FILTERS.map((f) => (
            <Link
              key={f}
              href={href({ f, q: search || undefined })}
              aria-current={filter === f ? "true" : undefined}
              className={cx(
                "inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition-colors",
                filter === f
                  ? "bg-brand text-on-brand shadow-[0_1px_2px_rgb(0_0_0/0.2),0_6px_14px_-8px_var(--brand)]"
                  : "bg-surface text-ink-2 ring-1 ring-line ring-inset hover:bg-surface-2",
              )}
            >
              {FILTER_LABELS[f]}
              {!allDates && (
                <span
                  className={cx(
                    "min-w-5 rounded-full px-1.5 text-center text-xs leading-5 tabular-nums",
                    filter === f ? "bg-white/20 text-on-brand" : "bg-surface-3 text-muted",
                  )}
                >
                  {counts[f]}
                </span>
              )}
            </Link>
          ))}
        </nav>

        <ReservationList rows={visible} groupByDate={allDates} slug={slug} now={now} />
      </div>

      <aside className="hidden space-y-4 lg:block">
        <Card>{calendar}</Card>
        <div className="flex flex-col gap-2">
          <Link href={href({ date: "all", f: "upcoming" })} className={buttonClass("secondary")}>
            Toutes les réservations à venir
          </Link>
          <Link href={`${base}/new${allDates ? "" : `?date=${date}`}`} className={buttonClass("primary")}>
            <Plus aria-hidden="true" />
            Ajouter une réservation
          </Link>
        </div>
      </aside>
    </div>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);
}

function ReservationList({
  rows,
  groupByDate,
  slug,
  now,
}: {
  rows: ReservationWithCustomer[];
  groupByDate: boolean;
  slug: string;
  now: { date: string; minutes: number };
}) {
  if (!rows.length) {
    return (
      <Card className="flex flex-col items-center gap-3 py-10!">
        <span className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand-ink">
          <CalendarX2 aria-hidden="true" className="size-6" />
        </span>
        <p className="text-center text-sm text-muted">Aucune réservation ici.</p>
      </Card>
    );
  }
  const groups = new Map<string, ReservationWithCustomer[]>();
  for (const r of rows) {
    const key = groupByDate ? r.date : "";
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return (
    <div className="space-y-4">
      {[...groups].map(([day, list]) => (
        <section key={day || "day"} aria-label={day ? formatDate(day, "fr") : undefined}>
          {day && (
            <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-[0.12em] text-muted first-letter:uppercase">
              <Link href={`/app/${slug}?date=${day}`} className="hover:text-brand-ink hover:underline">
                {formatDate(day, "fr")}
              </Link>
            </h2>
          )}
          <ul className="divide-y divide-line overflow-hidden rounded-[1.25rem] border border-line bg-surface shadow-card">
            {list.map((r) => {
              const status = displayStatus(r, now);
              return (
                <li
                  key={r.id}
                  className={cx(
                    "flex flex-wrap items-center gap-x-4 gap-y-2 p-3 transition-colors sm:p-4",
                    status === "pending"
                      ? "bg-warn-soft/60 shadow-[inset_3px_0_0_var(--warn)]"
                      : "hover:bg-surface-2",
                  )}
                >
                  <Link
                    href={`/app/${slug}/reservations/${r.id}`}
                    className="flex min-w-0 basis-full items-center gap-3 rounded-lg sm:flex-1 sm:basis-0 sm:gap-4"
                  >
                    <span className="w-14 shrink-0 text-lg font-bold tabular-nums text-brand-ink">
                      {formatTime(r.start_min, "fr")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate font-semibold text-ink">
                          {r.first_name} {r.last_name}
                        </span>
                        <span className="inline-flex items-center gap-1 text-sm font-semibold text-muted">
                          <Users aria-hidden="true" className="size-3.5" />
                          {r.party_size} pers.
                        </span>
                        <Badge tone={status}>{STATUS_LABELS[status]}</Badge>
                        {r.special && <Badge tone="special">{r.special}</Badge>}
                        {r.source === "phone" && <Badge>Tél.</Badge>}
                      </span>
                      <span className="mt-0.5 block truncate text-sm text-muted">
                        {r.phone ? formatPhone(r.phone) : r.email}
                        {r.note && <span className="italic"> · « {r.note} »</span>}
                      </span>
                    </span>
                  </Link>
                  {status === "pending" && (
                    <PendingButtons compact action={changeStatusAction.bind(null, slug, r.id)} />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
