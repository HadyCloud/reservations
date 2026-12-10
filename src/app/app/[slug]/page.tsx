import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Calendar } from "@/components/Calendar";
import { Badge, buttonClass, Card, cx, inputClass } from "@/components/ui";
import { requireRestaurant } from "@/lib/auth";
import { db } from "@/lib/env";
import { formatPhone } from "@/lib/phone";
import { busyDays, listReservations, type ReservationWithCustomer, summarizeDay } from "@/lib/repo";
import {
  displayStatus,
  FILTER_LABELS,
  FILTERS,
  type Filter,
  isFilter,
  matchesFilter,
  STATUS_LABELS,
} from "@/lib/status";
import { addDays, formatDate, formatTime, isDate, zonedNow } from "@/lib/time";
import { changeStatusAction } from "./actions";
import { PendingButtons } from "./StatusButtons";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export default async function DayPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const { restaurant } = await requireRestaurant(slug);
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
  const [rows, busy] = await Promise.all([
    listReservations(database, {
      restaurantId: restaurant.id,
      date: allDates ? null : date,
      filter: allDates ? filter : "all",
      search,
      now,
    }),
    busyDays(database, restaurant.id, month),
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

  const calendar = (
    <Calendar
      month={month}
      selected={allDates ? null : date}
      today={now.date}
      busy={busy}
      hrefFor={(p) => (p.date ? href({ date: p.date }) : href({ month: p.month }))}
    />
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <AutoRefresh seconds={30} />
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {allDates ? (
            <h1 className="mr-auto text-2xl font-bold tracking-tight text-stone-900">
              {search ? `Recherche : « ${search} »` : "Toutes les dates"}
            </h1>
          ) : (
            <>
              <h1 className="basis-full text-2xl font-bold tracking-tight text-stone-900 first-letter:uppercase sm:mr-auto sm:basis-auto">
                {formatDate(date, "fr", {
                  year: date.slice(0, 4) === now.date.slice(0, 4) ? undefined : "numeric",
                })}
                {date === now.date && (
                  <span className="ml-2 align-middle text-sm font-semibold text-emerald-700">
                    Aujourd&apos;hui
                  </span>
                )}
              </h1>
              <Link
                href={href({ date: addDays(date, -1) })}
                className={buttonClass("secondary", "px-3")}
                aria-label="Jour précédent"
              >
                ←
              </Link>
              {date !== now.date && (
                <Link href={href({ date: now.date })} className={buttonClass("secondary")}>
                  Aujourd&apos;hui
                </Link>
              )}
              <Link
                href={href({ date: addDays(date, 1) })}
                className={buttonClass("secondary", "px-3")}
                aria-label="Jour suivant"
              >
                →
              </Link>
            </>
          )}
        </div>

        <search>
          <form action={base} className="flex gap-2">
            <label htmlFor="q" className="sr-only">
              Rechercher un client
            </label>
            <input
              id="q"
              name="q"
              defaultValue={search}
              placeholder="Rechercher un nom ou un téléphone"
              className={inputClass}
            />
            <button type="submit" className={buttonClass("secondary")}>
              Rechercher
            </button>
          </form>
        </search>

        {services.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {services.map((s) => {
              const ratio = s.peak / restaurant.capacity;
              return (
                <Card key={s.label} className="p-4!">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-stone-600">
                      {s.label} · {formatTime(s.open, "fr")}–{formatTime(s.close, "fr")}
                    </p>
                    <p className="text-sm text-stone-500">{s.covers} couverts réservés</p>
                  </div>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-stone-900">
                    {s.peak}
                    <span className="text-base font-semibold text-stone-500">/{restaurant.capacity}</span>
                    <span className="ml-2 text-xs font-semibold text-stone-500">au plus fort</span>
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100" aria-hidden="true">
                    <div
                      className={cx(
                        "h-full rounded-full",
                        ratio >= 1 ? "bg-red-600" : ratio >= 0.8 ? "bg-amber-500" : "bg-emerald-600",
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
          <p className="text-sm text-stone-600">Restaurant fermé ce jour-là (d&apos;après les horaires).</p>
        )}

        <nav aria-label="Filtrer les réservations" className="-mx-1 flex gap-1 overflow-x-auto">
          {FILTERS.map((f) => (
            <Link
              key={f}
              href={href({ f, q: search || undefined })}
              aria-current={filter === f ? "true" : undefined}
              className={cx(
                "whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold",
                filter === f
                  ? "bg-stone-900 text-white"
                  : "bg-white text-stone-700 ring-1 ring-stone-200 hover:bg-stone-50",
              )}
            >
              {FILTER_LABELS[f]}
              {!allDates && (
                <span
                  className={cx("ml-1.5 tabular-nums", filter === f ? "text-stone-300" : "text-stone-500")}
                >
                  {counts[f]}
                </span>
              )}
            </Link>
          ))}
        </nav>

        <ReservationList rows={visible} groupByDate={allDates} slug={slug} now={now} />

        <details className="lg:hidden">
          <summary className="cursor-pointer text-sm font-semibold text-stone-700">Calendrier</summary>
          <Card className="mt-2">{calendar}</Card>
        </details>
      </div>

      <aside className="hidden space-y-4 lg:block">
        <Card>{calendar}</Card>
        <div className="flex flex-col gap-2">
          <Link href={href({ date: "all", f: "upcoming" })} className={buttonClass("secondary")}>
            Toutes les réservations à venir
          </Link>
          <Link href={`${base}/new${allDates ? "" : `?date=${date}`}`} className={buttonClass("primary")}>
            + Ajouter une réservation
          </Link>
        </div>
      </aside>
    </div>
  );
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
      <Card>
        <p className="text-center text-sm text-stone-600">Aucune réservation ici.</p>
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
            <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-stone-600 first-letter:uppercase">
              <Link href={`/app/${slug}?date=${day}`} className="hover:underline">
                {formatDate(day, "fr")}
              </Link>
            </h2>
          )}
          <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white">
            {list.map((r) => {
              const status = displayStatus(r, now);
              return (
                <li
                  key={r.id}
                  className={cx(
                    "flex flex-wrap items-center gap-x-4 gap-y-2 p-3 sm:p-4",
                    status === "pending" && "bg-amber-50/60",
                  )}
                >
                  <Link
                    href={`/app/${slug}/reservations/${r.id}`}
                    className="flex min-w-0 basis-full items-center gap-3 sm:flex-1 sm:basis-0 sm:gap-4"
                  >
                    <span className="w-14 shrink-0 text-lg font-bold tabular-nums text-stone-900">
                      {formatTime(r.start_min, "fr")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate font-semibold text-stone-900">
                          {r.first_name} {r.last_name}
                        </span>
                        <span className="text-sm font-semibold text-stone-600">{r.party_size} pers.</span>
                        <Badge tone={status}>{STATUS_LABELS[status]}</Badge>
                        {r.source === "phone" && <Badge>Tél.</Badge>}
                      </span>
                      <span className="mt-0.5 block truncate text-sm text-stone-500">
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
