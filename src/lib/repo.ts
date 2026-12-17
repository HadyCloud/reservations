import type { D1Database } from "@cloudflare/workers-types";
import { type Hold, peakLoad } from "./capacity";
import { fullName } from "./names";
import { emailKey, isEmailKey, realPhone } from "./phone";
import { parseHours, parseSettings, type Settings, type WeekHours } from "./settings";
import { closeMinutes, windowsFor } from "./slots";
import { type Filter, filterCondition, type Status } from "./status";
import { toMinutes } from "./time";

/** Data access. Every query on business data is scoped by restaurant_id. */

export type RestaurantRow = {
  id: number;
  slug: string;
  name: string;
  website: string;
  allowed_origins: string;
  capacity: number;
  hours: string;
  settings: string;
  reservation_email: string;
  reservation_phone: string | null;
  email_from: string | null;
  email_from_name: string | null;
  brevo_key_enc: string | null;
  timezone: string;
  active: number;
};

export type Restaurant = Omit<RestaurantRow, "hours" | "settings" | "allowed_origins"> & {
  hours: WeekHours;
  settings: Settings;
  allowedOrigins: string[];
};

export function toRestaurant(row: RestaurantRow): Restaurant {
  let allowedOrigins: string[] = [];
  try {
    const parsed = JSON.parse(row.allowed_origins || "[]");
    if (Array.isArray(parsed)) allowedOrigins = parsed.filter((o): o is string => typeof o === "string");
  } catch {}
  return {
    ...row,
    hours: parseHours(row.hours),
    settings: parseSettings(row.settings),
    allowedOrigins,
  };
}

export async function getRestaurantBySlug(db: D1Database, slug: string): Promise<Restaurant | null> {
  const row = await db.prepare("SELECT * FROM restaurants WHERE slug = ?").bind(slug).first<RestaurantRow>();
  return row ? toRestaurant(row) : null;
}

export async function getRestaurantById(db: D1Database, id: number): Promise<Restaurant | null> {
  const row = await db.prepare("SELECT * FROM restaurants WHERE id = ?").bind(id).first<RestaurantRow>();
  return row ? toRestaurant(row) : null;
}

export type ReservationRow = {
  id: number;
  restaurant_id: number;
  customer_id: number;
  date: string;
  start_min: number;
  duration_min: number;
  party_size: number;
  note: string | null;
  lang: string;
  status: Status;
  decline_reason: string | null;
  source: "web" | "phone";
  /** Name of the special night ("Open Wings") the booking belongs to, null for a regular one. */
  special: string | null;
  created_at: string;
  updated_at: string;
};

export type ReservationWithCustomer = ReservationRow & {
  first_name: string;
  last_name: string;
  /** The customer's real number, or null when they left none (or were anonymised). */
  phone: string | null;
  email: string | null;
  internal_note: string | null;
};

/** A row as stored: customers.phone may hold the key of a customer without a number (see realPhone). */
type StoredReservationWithCustomer = Omit<ReservationWithCustomer, "phone"> & { phone: string };
const withRealPhone = (row: StoredReservationWithCustomer): ReservationWithCustomer => ({
  ...row,
  phone: realPhone(row.phone),
});

const SELECT_WITH_CUSTOMER = `SELECT r.*, c.first_name, c.last_name, c.phone, c.email, c.internal_note
  FROM reservations r JOIN customers c ON c.id = r.customer_id`;

/** Covers held on a day (pending + confirmed), optionally ignoring one reservation (when editing it). */
export async function holdsForDay(
  db: D1Database,
  restaurantId: number,
  date: string,
  exceptId?: number,
): Promise<Hold[]> {
  const { results } = await db
    .prepare(
      `SELECT start_min, duration_min, party_size FROM reservations
       WHERE restaurant_id = ? AND date = ? AND status IN ('pending','confirmed') AND id != ?`,
    )
    .bind(restaurantId, date, exceptId ?? -1)
    .all<{ start_min: number; duration_min: number; party_size: number }>();
  return results.map((r) => ({
    startMin: r.start_min,
    durationMin: r.duration_min,
    partySize: r.party_size,
  }));
}

export type CustomerInput = { firstName: string; lastName: string; phone: string | null; email: string };

/**
 * One customer per phone number and restaurant; details are refreshed on each booking. A customer who left no
 * number is keyed by email and name (see emailKey): the same person booking later with a number keeps their
 * record and its history, and so does a customer known by number who books again without it.
 */
export async function upsertCustomer(
  db: D1Database,
  restaurantId: number,
  c: CustomerInput,
): Promise<number> {
  const email = c.email.trim().toLowerCase();
  let key = c.phone;
  if (email) {
    const { results } = await db
      .prepare(
        `SELECT phone, first_name, last_name FROM customers
         WHERE restaurant_id = ? AND email = ? ORDER BY updated_at DESC, id DESC`,
      )
      .bind(restaurantId, email)
      .all<{ phone: string; first_name: string; last_name: string }>();
    const wanted = fullName(c.firstName, c.lastName).toLowerCase();
    const same = results.find((r) => fullName(r.first_name, r.last_name).toLowerCase() === wanted);
    if (same && !key) key = same.phone;
    if (same && key && isEmailKey(same.phone)) {
      // They gave a number this time: their earlier record (no number) takes it, unless it is already used.
      await db
        .prepare(
          `UPDATE customers SET phone = ?1, updated_at = datetime('now')
           WHERE restaurant_id = ?2 AND phone = ?3
             AND NOT EXISTS (SELECT 1 FROM customers WHERE restaurant_id = ?2 AND phone = ?1)`,
        )
        .bind(key, restaurantId, same.phone)
        .run();
    }
  }
  if (!key) {
    if (!email) throw new Error("A customer needs a phone number or an email");
    key = emailKey(email, c.firstName, c.lastName);
  }
  const row = await db
    .prepare(
      `INSERT INTO customers (restaurant_id, first_name, last_name, phone, email)
       VALUES (?1, ?2, ?3, ?4, NULLIF(?5, ''))
       ON CONFLICT (restaurant_id, phone) DO UPDATE SET
         first_name = excluded.first_name,
         last_name = excluded.last_name,
         email = COALESCE(excluded.email, customers.email),
         updated_at = datetime('now')
       RETURNING id`,
    )
    .bind(restaurantId, c.firstName, c.lastName, key, email)
    .first<{ id: number }>();
  if (!row) throw new Error("Customer upsert failed");
  return row.id;
}

export type NewReservation = {
  restaurantId: number;
  customerId: number;
  date: string;
  startMin: number;
  durationMin: number;
  partySize: number;
  note: string;
  lang: string;
  status: Status;
  source: "web" | "phone";
  /** See ReservationRow.special. */
  special: string | null;
};

/**
 * Inserts the reservation only if the restaurant still has room for the whole stay, in ONE statement:
 * SQLite (D1) runs statements one at a time, so two simultaneous requests can never both take the last seats.
 * The peak load is evaluated at the requested time and at every booking start inside the stay.
 * Returns the new id, or null when full.
 */
export async function insertReservationIfRoom(
  db: D1Database,
  r: NewReservation,
  capacity: number,
): Promise<number | null> {
  const end = r.startMin + r.durationMin;
  const row = await db
    .prepare(
      `INSERT INTO reservations
         (restaurant_id, customer_id, date, start_min, duration_min, party_size, note, lang, status, source, special)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, NULLIF(?7, ''), ?8, ?9, ?10, ?13
       WHERE ?6 + (
         SELECT COALESCE(MAX((
           SELECT COALESCE(SUM(h.party_size), 0) FROM reservations h
           WHERE h.restaurant_id = ?1 AND h.date = ?3 AND h.status IN ('pending','confirmed')
             AND h.start_min <= p.t AND p.t < h.start_min + h.duration_min
         )), 0)
         FROM (
           SELECT ?4 AS t
           UNION
           SELECT start_min FROM reservations
           WHERE restaurant_id = ?1 AND date = ?3 AND status IN ('pending','confirmed')
             AND start_min > ?4 AND start_min < ?11
         ) p
       ) <= ?12
       RETURNING id`,
    )
    .bind(
      r.restaurantId,
      r.customerId,
      r.date,
      r.startMin,
      r.durationMin,
      r.partySize,
      r.note,
      r.lang,
      r.status,
      r.source,
      end,
      capacity,
      r.special,
    )
    .first<{ id: number }>();
  return row?.id ?? null;
}

/** Staff bookings may exceed capacity (the UI warns first). */
export async function insertReservation(db: D1Database, r: NewReservation): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO reservations
         (restaurant_id, customer_id, date, start_min, duration_min, party_size, note, lang, status, source, special)
       VALUES (?, ?, ?, ?, ?, ?, NULLIF(?, ''), ?, ?, ?, ?) RETURNING id`,
    )
    .bind(
      r.restaurantId,
      r.customerId,
      r.date,
      r.startMin,
      r.durationMin,
      r.partySize,
      r.note,
      r.lang,
      r.status,
      r.source,
      r.special,
    )
    .first<{ id: number }>();
  if (!row) throw new Error("Insert failed");
  return row.id;
}

export async function logEvent(
  db: D1Database,
  reservationId: number,
  userId: number | null,
  action: string,
  detail?: Record<string, unknown>,
): Promise<void> {
  await db
    .prepare("INSERT INTO reservation_events (reservation_id, user_id, action, detail) VALUES (?, ?, ?, ?)")
    .bind(reservationId, userId, action, detail ? JSON.stringify(detail) : null)
    .run();
}

export async function getReservation(
  db: D1Database,
  restaurantId: number,
  id: number,
): Promise<ReservationWithCustomer | null> {
  const row = await db
    .prepare(`${SELECT_WITH_CUSTOMER} WHERE r.restaurant_id = ? AND r.id = ?`)
    .bind(restaurantId, id)
    .first<StoredReservationWithCustomer>();
  return row ? withRealPhone(row) : null;
}

export type ListQuery = {
  restaurantId: number;
  /** null = every date */
  date: string | null;
  filter: Filter;
  search: string;
  now: { date: string; minutes: number };
  limit?: number;
};

export async function listReservations(db: D1Database, q: ListQuery): Promise<ReservationWithCustomer[]> {
  const where: string[] = ["r.restaurant_id = ?"];
  const params: (string | number)[] = [q.restaurantId];
  if (q.date) {
    where.push("r.date = ?");
    params.push(q.date);
  }
  const cond = filterCondition(q.filter, q.now);
  where.push(cond.sql);
  params.push(...cond.params);
  const search = q.search.trim();
  if (search) {
    const digits = search.replace(/\D/g, "");
    const phoneMatch = digits.length >= 3 ? " OR (c.phone LIKE ? AND c.phone NOT LIKE 'email:%')" : "";
    where.push(
      `(c.first_name LIKE ? OR c.last_name LIKE ? OR (c.first_name || ' ' || c.last_name) LIKE ?${phoneMatch})`,
    );
    const like = `%${search.replace(/[%_]/g, "")}%`;
    params.push(like, like, like);
    if (digits.length >= 3) params.push(`%${digits.replace(/^0/, "")}%`);
  }
  // A single day reads in service order; "every date" shows the nearest upcoming first, past ones last.
  const order = q.date
    ? "r.start_min ASC, r.id ASC"
    : q.filter === "upcoming" || q.filter === "pending"
      ? "r.date ASC, r.start_min ASC"
      : "r.date DESC, r.start_min DESC";
  const { results } = await db
    .prepare(`${SELECT_WITH_CUSTOMER} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ?`)
    .bind(...params, q.limit ?? 300)
    .all<StoredReservationWithCustomer>();
  return results.map(withRealPhone);
}

/** Number of pending requests from today on (badge in the header). */
export async function countPending(db: D1Database, restaurantId: number, today: string): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM reservations WHERE restaurant_id = ? AND status = 'pending' AND date >= ?",
    )
    .bind(restaurantId, today)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Days of a month that have at least one pending or confirmed booking (dots on the calendar). */
export async function busyDays(
  db: D1Database,
  restaurantId: number,
  month: string,
): Promise<Map<string, { covers: number; pending: number }>> {
  const { results } = await db
    .prepare(
      `SELECT date, SUM(party_size) AS covers, SUM(status = 'pending') AS pending FROM reservations
       WHERE restaurant_id = ? AND date LIKE ? AND status IN ('pending','confirmed')
       GROUP BY date`,
    )
    .bind(restaurantId, `${month}-%`)
    .all<{ date: string; covers: number; pending: number }>();
  return new Map(results.map((r) => [r.date, { covers: r.covers, pending: r.pending }]));
}

export type ServiceSummary = { label: string; open: string; close: string; peak: number; covers: number };

/** Per service of the day: peak of covers held at the same time, and total covers booked. */
export function summarizeDay(
  date: string,
  hours: WeekHours,
  holds: readonly (Hold & { status?: Status })[],
): ServiceSummary[] {
  const windows = windowsFor(date, hours);
  return windows.map((w, i) => {
    const from = toMinutes(w.open);
    const to = closeMinutes(w);
    const inService = holds.filter((h) => h.startMin >= from && h.startMin < to);
    return {
      label: windows.length === 2 ? (i === 0 ? "Midi" : "Soir") : `Service ${i + 1}`,
      open: w.open,
      close: w.close,
      peak: peakLoad(holds, from, to),
      covers: inService.reduce((s, h) => s + h.partySize, 0),
    };
  });
}

export async function setStatus(
  db: D1Database,
  restaurantId: number,
  id: number,
  status: Status,
  declineReason?: string | null,
): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE reservations SET status = ?, decline_reason = ?, updated_at = datetime('now')
       WHERE restaurant_id = ? AND id = ?`,
    )
    .bind(status, declineReason ?? null, restaurantId, id)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export type CustomerRow = {
  id: number;
  restaurant_id: number;
  first_name: string;
  last_name: string;
  phone: string;
  email: string | null;
  internal_note: string | null;
  created_at: string;
};

export async function getCustomer(
  db: D1Database,
  restaurantId: number,
  id: number,
): Promise<CustomerRow | null> {
  return db
    .prepare("SELECT * FROM customers WHERE restaurant_id = ? AND id = ?")
    .bind(restaurantId, id)
    .first<CustomerRow>();
}

export async function customerHistory(
  db: D1Database,
  restaurantId: number,
  customerId: number,
): Promise<ReservationRow[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM reservations WHERE restaurant_id = ? AND customer_id = ?
       ORDER BY date DESC, start_min DESC LIMIT 100`,
    )
    .bind(restaurantId, customerId)
    .all<ReservationRow>();
  return results;
}

/** Fixed-window rate limit. Returns false once `limit` hits are reached within `windowMs`. */
export async function rateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const now = Date.now();
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN rate_limits.window_start <= ?2 - ?3 THEN 1 ELSE rate_limits.count + 1 END,
         window_start = CASE WHEN rate_limits.window_start <= ?2 - ?3 THEN ?2 ELSE rate_limits.window_start END
       RETURNING count`,
    )
    .bind(key, now, windowMs)
    .first<{ count: number }>();
  return (row?.count ?? 0) <= limit;
}
