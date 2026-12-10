import { fits } from "./capacity";
import { canEmail, sendRestaurantEmail } from "./email";
import { type CustomerEmailKind, customerEmail, restaurantNewBookingEmail } from "./emails";
import { afterResponse, db } from "./env";
import { fullName } from "./names";
import {
  holdsForDay,
  insertReservationIfRoom,
  logEvent,
  type ReservationWithCustomer,
  type Restaurant,
  rateLimit,
  upsertCustomer,
} from "./repo";
import { isWithinBookingWindow, slotsForDate, windowsFor } from "./slots";
import { toMinutes, zonedNow } from "./time";
import { verifyTurnstile } from "./turnstile";
import type { BookingRequest, Lang } from "./validation";

export type AvailableSlot = { time: string; service: number; available: boolean };

export async function availability(r: Restaurant, date: string, partySize: number) {
  const now = zonedNow(new Date(), r.timezone);
  const slots = slotsForDate(date, r.hours, r.settings);
  const holds = slots.length ? await holdsForDay(db(), r.id, date) : [];
  return {
    date,
    windows: windowsFor(date, r.hours),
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
  const bookable = slotsForDate(req.date, r.hours, r.settings).some((s) => s.min === startMin);
  if (!bookable || !isWithinBookingWindow(req.date, startMin, now, r.settings))
    return { ok: false, error: "slot" };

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
