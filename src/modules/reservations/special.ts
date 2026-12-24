import type { D1Database } from "@cloudflare/workers-types";
import { formatTime, toMinutes } from "@/core/time";
import type { ServiceWindow, Settings, Special } from "./settings";
import { closeMinutes, type Slot, slotsInWindow } from "./slots";

/**
 * Special nights (e.g. "Open Wings"): a custom booking button set in the platform admin (settings.special:
 * name, description, hours) and dates added by the restaurant (special_dates). On those dates, during those
 * hours, only special bookings are taken; lunch and the other days stay regular.
 */

/** The custom button is on and named. */
export function specialOn(settings: Settings): boolean {
  return settings.special.enabled && settings.special.label.trim().length > 0;
}

export function specialWindows(special: Special): ServiceWindow[] {
  return [...special.sittings].sort((a, b) => toMinutes(a.open) - toMinutes(b.open));
}

/** "19h–20h30, 21h–22h30" (fr) / "19:00–20:30, 21:00–22:30". */
export function specialHoursText(special: Special, lang: string): string {
  return specialWindows(special)
    .map((w) => `${formatTime(w.open, lang)}–${formatTime(w.close, lang)}`)
    .join(lang === "ar" ? "، " : ", ");
}

/**
 * Bookable times of a special night: the start of each service when startOnly, otherwise every slot step
 * up to the restaurant's "last booking before closing".
 */
export function specialSlots(settings: Settings): Slot[] {
  const windows = specialWindows(settings.special);
  const slots = settings.special.startOnly
    ? windows.map((w, i) => ({ min: toMinutes(w.open), time: w.open, service: i }))
    : windows.flatMap((w, i) => slotsInWindow(w, settings, i));
  return slots.filter((s, i) => slots.findIndex((o) => o.min === s.min) === i).sort((a, b) => a.min - b.min);
}

/** Does a booking starting at this time fall within one of the special night's services? */
export function inSpecialHours(special: Special, startMin: number): boolean {
  return special.sittings.some((w) => startMin >= toMinutes(w.open) && startMin < closeMinutes(w));
}

export async function isSpecialDate(db: D1Database, restaurantId: number, date: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS yes FROM special_dates WHERE restaurant_id = ? AND date = ?")
    .bind(restaurantId, date)
    .first<{ yes: number }>();
  return row !== null;
}

/** The restaurant's special dates between two days (included), in order. */
export async function specialDates(
  db: D1Database,
  restaurantId: number,
  from: string,
  to: string,
): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT date FROM special_dates WHERE restaurant_id = ? AND date BETWEEN ? AND ? ORDER BY date")
    .bind(restaurantId, from, to)
    .all<{ date: string }>();
  return results.map((r) => r.date);
}

export async function addSpecialDate(db: D1Database, restaurantId: number, date: string): Promise<void> {
  await db
    .prepare("INSERT INTO special_dates (restaurant_id, date) VALUES (?, ?) ON CONFLICT DO NOTHING")
    .bind(restaurantId, date)
    .run();
}

/** Bookings already made for that night keep their label. */
export async function removeSpecialDate(db: D1Database, restaurantId: number, date: string): Promise<void> {
  await db
    .prepare("DELETE FROM special_dates WHERE restaurant_id = ? AND date = ?")
    .bind(restaurantId, date)
    .run();
}

/** Name of the special night for a booking at this date and time, or null (button off, other day or hours). */
export async function specialLabelFor(
  db: D1Database,
  restaurant: { id: number; settings: Settings },
  date: string,
  startMin: number,
): Promise<string | null> {
  const { settings } = restaurant;
  if (!specialOn(settings) || !inSpecialHours(settings.special, startMin)) return null;
  return (await isSpecialDate(db, restaurant.id, date)) ? settings.special.label : null;
}
