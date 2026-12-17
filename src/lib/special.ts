import type { D1Database } from "@cloudflare/workers-types";
import type { ServiceWindow, Settings, Special } from "./settings";
import { closeMinutes, type Slot, slotsInWindow } from "./slots";
import { toMinutes } from "./time";

/**
 * Special nights (e.g. "Open Wings"): a custom booking button set in the platform admin (settings.special:
 * name, description, hours) and dates added by the restaurant (special_dates). On those dates, during those
 * hours, only special bookings are taken; lunch and the other days stay regular.
 */

/** The custom button is on and named. */
export function specialOn(settings: Settings): boolean {
  return settings.special.enabled && settings.special.label.trim().length > 0;
}

export function specialWindow(special: Special): ServiceWindow {
  return { open: special.open, close: special.close };
}

/** Bookable times of a special night: same step and "last booking before closing" as the restaurant. */
export function specialSlots(settings: Settings): Slot[] {
  return slotsInWindow(specialWindow(settings.special), settings);
}

/** Does a booking starting at this time fall within the special night's hours? */
export function inSpecialHours(special: Special, startMin: number): boolean {
  return startMin >= toMinutes(special.open) && startMin < closeMinutes(specialWindow(special));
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
