import { afterResponse, db } from "@/core/env";
import { rateLimit } from "@/core/rate-limit";
import { toMinutes, zonedNow } from "@/core/time";
import { fits } from "./capacity";
import { canEmail, sendRestaurantEmail } from "./email";
import { type CustomerEmailKind, customerEmail, restaurantNewBookingEmail } from "./emails";
import { fullName } from "./names";
import {
  holdsForDay,
  insertReservationIfRoom,
  logEvent,
  type ReservationWithCustomer,
  type Restaurant,
  upsertCustomer,
} from "./repo";
import type { ServiceWindow } from "./settings";
import { isWithinBookingWindow, type Slot, slotsForDate, windowsFor } from "./slots";
import { inSpecialHours, isSpecialDate, specialOn, specialSlots, specialWindows } from "./special";
import { verifyTurnstile } from "./turnstile";
import type { BookingRequest, Lang } from "./validation";

export type AvailableSlot = { time: string; service: number; available: boolean };

/**
 * Times offered on a date. Regular booking: the opening hours, minus the special night's hours on a special
 * date (those are kept for the special night). Special booking: the special night's hours, on its dates only.
 */
export async function offeredSlots(
  r: Restaurant,
  date: string,
  special: boolean,
): Promise<{ slots: Slot[]; windows: ServiceWindow[]; specialDay: boolean }> {
  const specialDay = specialOn(r.settings) && (await isSpecialDate(db(), r.id, date));
  if (special) {
    return specialDay
      ? { slots: specialSlots(r.settings), windows: specialWindows(r.settings.special), specialDay }
      : { slots: [], windows: [], specialDay };
  }
  const slots = slotsForDate(date, r.hours, r.settings);
  return {
    slots: specialDay ? slots.filter((s) => !inSpecialHours(r.settings.special, s.min)) : slots,
    windows: windowsFor(date, r.hours),
    specialDay,
  };
}

export async function availability(r: Restaurant, date: string, partySize: number, special = false) {
  const now = zonedNow(new Date(), r.timezone);
  const { slots, windows, specialDay } = await offeredSlots(r, date, special);
  const holds = slots.length ? await holdsForDay(db(), r.id, date) : [];
  return {
    date,
    windows,
    /** A special night that day (regular bookings: its hours are not offered). */
    specialDay,
    slots: slots.map<AvailableSlot>((s) => ({
      time: s.time,
      service: s.service,
      available:
        isWithinBookingWindow(date, s.min, now, r.settings) &&
        fits(holds, s.min, r.settings.durationMin, partySize, r.capacity),
    })),
  };
}

export type CreateError = "full" | "slot" | "rate" | "captcha" | "group";

/**
 * A booking from the public form: checks, then an atomic insert, then emails. With settings.autoConfirm (the
 * default) it is "confirmed" at once and the customer gets the confirmation; otherwise it is a "pending" request.
 */
export async function createWebBooking(
  r: Restaurant,
  req: BookingRequest,
  ip: string,
  dashboardUrl: string,
): Promise<{ ok: true; id: number; status: "confirmed" | "pending" } | { ok: false; error: CreateError }> {
  const database = db();
  if (!(await rateLimit(database, `book:ip:${ip}`, 10, 60 * 60 * 1000))) return { ok: false, error: "rate" };
  if (!(await verifyTurnstile(req.turnstileToken, ip))) return { ok: false, error: "captcha" };
  if (req.partySize > r.settings.maxPartyOnline) return { ok: false, error: "group" };

  const startMin = toMinutes(req.time);
  const now = zonedNow(new Date(), r.timezone);
  const { slots, specialDay } = await offeredSlots(r, req.date, req.special);
  if (!slots.some((s) => s.min === startMin) || !isWithinBookingWindow(req.date, startMin, now, r.settings))
    return { ok: false, error: "slot" };
  const special =
    specialDay && inSpecialHours(r.settings.special, startMin) ? r.settings.special.label : null;

  // Anti-abuse: at most 3 upcoming online bookings (requests or confirmed) per phone number or email.
  const upcomingForContact = await database
    .prepare(
      `SELECT COUNT(*) AS n FROM reservations r JOIN customers c ON c.id = r.customer_id
       WHERE r.restaurant_id = ?1 AND (c.phone = ?2 OR c.email = ?3)
         AND r.status IN ('pending', 'confirmed') AND r.date >= ?4`,
    )
    .bind(r.id, req.phone, req.email, now.date)
    .first<{ n: number }>();
  if ((upcomingForContact?.n ?? 0) >= 3) return { ok: false, error: "rate" };
  const status = r.settings.autoConfirm ? "confirmed" : "pending";

  const customerId = await upsertCustomer(database, r.id, req);
  const id = await insertReservationIfRoom(
    database,
    {
      restaurantId: r.id,
      customerId,
      date: req.date,
      startMin,
      durationMin: r.settings.durationMin,
      partySize: req.partySize,
      note: req.note,
      lang: req.lang,
      status,
      source: "web",
      special,
    },
    r.capacity,
  );
  if (id === null) return { ok: false, error: "full" };
  await logEvent(database, id, null, status === "confirmed" ? "booked" : "created", { source: "web" });

  const info = {
    restaurantName: r.name,
    firstName: req.firstName,
    lastName: req.lastName,
    phone: req.phone,
    email: req.email,
    date: req.date,
    startMin,
    partySize: req.partySize,
    note: req.note,
    lang: req.lang,
    special,
  };
  afterResponse(
    Promise.all([
      sendRestaurantEmail(
        r,
        { email: req.email, name: fullName(req.firstName, req.lastName) },
        customerEmail(status === "confirmed" ? "confirmed" : "received", info),
      ),
      sendRestaurantEmail(
        r,
        { email: r.reservation_email, name: r.name },
        restaurantNewBookingEmail(info, `${dashboardUrl}/reservations/${id}`, status === "confirmed"),
      ),
    ]),
  );
  return { ok: true, id, status };
}

/** Emails the customer about a change made by the restaurant (if both sides have email). */
export async function notifyCustomer(
  r: Restaurant,
  res: ReservationWithCustomer,
  kind: CustomerEmailKind,
  userId: number,
  reason?: string | null,
): Promise<"sent" | "no-email" | "not-configured" | "failed"> {
  if (!res.email) return "no-email";
  if (!canEmail(r)) return "not-configured";
  const result = await sendRestaurantEmail(
    r,
    { email: res.email, name: fullName(res.first_name, res.last_name) },
    customerEmail(
      kind,
      {
        restaurantName: r.name,
        firstName: res.first_name,
        date: res.date,
        startMin: res.start_min,
        partySize: res.party_size,
        note: res.note,
        lang: (res.lang as Lang) ?? "fr",
        special: res.special,
      },
      reason,
    ),
  );
  await logEvent(db(), res.id, userId, result.ok ? "email_sent" : "email_failed", {
    kind,
    ...(result.ok ? {} : { error: result.error }),
  });
  return result.ok ? "sent" : "failed";
}
