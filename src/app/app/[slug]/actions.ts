"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, fail, ok } from "@/core/action-state";
import { db } from "@/core/env";
import { addDays, isDate, toMinutes, zonedNow } from "@/core/time";
import { requireRestaurant } from "@/modules/reservations/access";
import { notifyCustomer } from "@/modules/reservations/booking";
import { fits, peakLoad } from "@/modules/reservations/capacity";
import { normalizePhone } from "@/modules/reservations/phone";
import {
  getReservation,
  holdsForDay,
  insertReservation,
  logEvent,
  setStatus,
  upsertCustomer,
} from "@/modules/reservations/repo";
import { hoursSchema, settingsSchema } from "@/modules/reservations/settings";
import {
  addSpecialDate,
  removeSpecialDate,
  specialLabelFor,
  specialOn,
} from "@/modules/reservations/special";
import type { Status } from "@/modules/reservations/status";
import { staffBookingSchema } from "@/modules/reservations/validation";

const str = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

const NOTIFY_RESULT: Record<string, string> = {
  sent: "Le client a été prévenu par email.",
  "no-email": "Pas d'email pour ce client : prévenez-le par SMS ou WhatsApp.",
  "not-configured": "L'envoi d'emails n'est pas configuré : prévenez le client par SMS ou WhatsApp.",
  failed: "L'email n'a pas pu partir : prévenez le client par SMS ou WhatsApp.",
};

function refresh(slug: string) {
  revalidatePath(`/app/${slug}`, "layout");
}

/** Accept / decline / cancel / no-show / restore. */
export async function changeStatusAction(
  slug: string,
  id: number,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  const { user, restaurant } = await requireRestaurant(slug);
  const database = db();
  const current = await getReservation(database, restaurant.id, id);
  if (!current) return fail("Réservation introuvable.");
  const intent = str(data, "intent");
  const transitions: Record<
    string,
    { from: Status[]; to: Status; email?: "confirmed" | "declined" | "cancelled" }
  > = {
    accept: { from: ["pending"], to: "confirmed", email: "confirmed" },
    decline: { from: ["pending"], to: "declined", email: "declined" },
    cancel: { from: ["pending", "confirmed"], to: "cancelled", email: "cancelled" },
    no_show: { from: ["confirmed"], to: "no_show" },
    arrived: { from: ["no_show"], to: "confirmed" },
    restore: { from: ["declined", "cancelled"], to: "pending" },
  };
  const t = transitions[intent];
  if (!t) return fail("Action inconnue.");
  if (!t.from.includes(current.status))
    return fail("Cette réservation a déjà été traitée. Rechargez la page.");

  if (intent === "restore") {
    const holds = await holdsForDay(database, restaurant.id, current.date, current.id);
    if (
      !fits(holds, current.start_min, current.duration_min, current.party_size, restaurant.capacity) &&
      str(data, "force") !== "1"
    ) {
      return fail("Le créneau est maintenant complet. Modifiez l'horaire ou cochez « Forcer ».");
    }
  }
  const reason =
    intent === "decline" || intent === "cancel" ? str(data, "reason").slice(0, 300) || null : null;
  await setStatus(database, restaurant.id, id, t.to, reason);
  await logEvent(database, id, user.id, intent, reason ? { reason } : undefined);

  let message =
    {
      accept: "Réservation acceptée.",
      decline: "Demande refusée.",
      cancel: "Réservation annulée.",
      no_show: "Marquée no-show.",
      arrived: "Marquée comme venue.",
      restore: "Remise en attente.",
    }[intent] ?? "";
  if (t.email && str(data, "notify") !== "0") {
    const updated = await getReservation(database, restaurant.id, id);
    if (updated)
      message += ` ${NOTIFY_RESULT[await notifyCustomer(restaurant, updated, t.email, user.id, reason)]}`;
  }
  refresh(slug);
  return ok(message);
}

type Parsed =
  | { ok: true; data: ReturnType<typeof staffBookingSchema.parse> }
  | { ok: false; state: ActionState };

function parseStaffBooking(data: FormData): Parsed {
  const parsed = staffBookingSchema.safeParse({
    firstName: str(data, "firstName"),
    lastName: str(data, "lastName"),
    phone: str(data, "phone"),
    email: str(data, "email"),
    date: str(data, "date"),
    time: str(data, "time"),
    partySize: str(data, "partySize"),
    note: str(data, "note"),
    lang: str(data, "lang") || "fr",
  });
  if (parsed.success) return { ok: true, data: parsed.data };
  if (parsed.error.issues.some((i) => i.message === "contact"))
    return { ok: false, state: fail("Indiquez au moins un téléphone ou un email.") };
  const field = String(parsed.error.issues[0]?.path[0] ?? "");
  const labels: Record<string, string> = {
    firstName: "le prénom",
    lastName: "le nom",
    phone: "le téléphone",
    email: "l'email",
    date: "la date",
    time: "l'heure",
    partySize: "le nombre de personnes",
  };
  return { ok: false, state: fail(`Vérifiez ${labels[field] ?? "le formulaire"}.`) };
}

/** Over capacity: refuse unless the "force" box is ticked. */
async function capacityCheck(
  restaurantId: number,
  capacity: number,
  date: string,
  startMin: number,
  durationMin: number,
  partySize: number,
  force: boolean,
  exceptId?: number,
): Promise<ActionState | null> {
  const holds = await holdsForDay(db(), restaurantId, date, exceptId);
  if (fits(holds, startMin, durationMin, partySize, capacity) || force) return null;
  const peak = peakLoad(holds, startMin, startMin + durationMin) + partySize;
  return fail(
    `Capacité dépassée : ${peak} couverts en même temps pour ${capacity} places. Cochez « Forcer » pour enregistrer quand même.`,
  );
}

/** Phone / walk-in booking, confirmed straight away. */
export async function createReservationAction(
  slug: string,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  const { user, restaurant } = await requireRestaurant(slug);
  const p = parseStaffBooking(data);
  if (!p.ok) return p.state;
  const b = p.data;
  const startMin = toMinutes(b.time);
  const durationMin = restaurant.settings.durationMin;
  const blocked = await capacityCheck(
    restaurant.id,
    restaurant.capacity,
    b.date,
    startMin,
    durationMin,
    b.partySize,
    str(data, "force") === "1",
  );
  if (blocked) return blocked;
  const database = db();
  const customerId = await upsertCustomer(database, restaurant.id, b);
  const id = await insertReservation(database, {
    restaurantId: restaurant.id,
    customerId,
    date: b.date,
    startMin,
    durationMin,
    partySize: b.partySize,
    note: b.note,
    lang: b.lang,
    status: "confirmed",
    source: "phone",
    // A booking during a special night's hours belongs to it ("Open Wings").
    special: await specialLabelFor(database, restaurant, b.date, startMin),
  });
  await logEvent(database, id, user.id, "created", { source: "phone" });
  if (b.email && str(data, "notify") === "1") {
    const created = await getReservation(database, restaurant.id, id);
    if (created) await notifyCustomer(restaurant, created, "confirmed", user.id);
  }
  refresh(slug);
  redirect(`/app/${slug}/reservations/${id}?created=1`);
}

/** Change date, time, party size or note. Confirmed bookings: the customer is emailed the new details. */
export async function updateReservationAction(
  slug: string,
  id: number,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  const { user, restaurant } = await requireRestaurant(slug);
  const database = db();
  const current = await getReservation(database, restaurant.id, id);
  if (!current) return fail("Réservation introuvable.");
  const p = parseStaffBooking(data);
  if (!p.ok) return p.state;
  const b = p.data;
  const startMin = toMinutes(b.time);
  const moved =
    b.date !== current.date || startMin !== current.start_min || b.partySize !== current.party_size;
  if (moved && (current.status === "pending" || current.status === "confirmed")) {
    const blocked = await capacityCheck(
      restaurant.id,
      restaurant.capacity,
      b.date,
      startMin,
      current.duration_min,
      b.partySize,
      str(data, "force") === "1",
      id,
    );
    if (blocked) return blocked;
  }
  await database.batch([
    database
      .prepare(
        `UPDATE customers SET first_name = ?, last_name = ?, email = NULLIF(?, ''), updated_at = datetime('now')
         WHERE restaurant_id = ? AND id = ?`,
      )
      .bind(b.firstName, b.lastName, b.email, restaurant.id, current.customer_id),
    database
      .prepare(
        `UPDATE reservations SET date = ?, start_min = ?, party_size = ?, note = NULLIF(?, ''), special = ?,
           updated_at = datetime('now')
         WHERE restaurant_id = ? AND id = ?`,
      )
      .bind(
        b.date,
        startMin,
        b.partySize,
        b.note,
        // Moved to another day or time: it belongs to the special night there, if any.
        b.date !== current.date || startMin !== current.start_min
          ? await specialLabelFor(database, restaurant, b.date, startMin)
          : current.special,
        restaurant.id,
        id,
      ),
  ]);
  await logEvent(database, id, user.id, "updated", {
    before: { date: current.date, start_min: current.start_min, party_size: current.party_size },
    after: { date: b.date, start_min: startMin, party_size: b.partySize },
  });
  let message = "Réservation modifiée.";
  if (moved && current.status === "confirmed" && str(data, "notify") === "1") {
    const updated = await getReservation(database, restaurant.id, id);
    if (updated)
      message += ` ${NOTIFY_RESULT[await notifyCustomer(restaurant, updated, "updated", user.id)]}`;
  }
  refresh(slug);
  redirect(`/app/${slug}/reservations/${id}?saved=${encodeURIComponent(message)}`);
}

export async function customerNoteAction(
  slug: string,
  customerId: number,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  const { restaurant } = await requireRestaurant(slug);
  const res = await db()
    .prepare(
      "UPDATE customers SET internal_note = NULLIF(?, ''), updated_at = datetime('now') WHERE restaurant_id = ? AND id = ?",
    )
    .bind(str(data, "internal_note").slice(0, 1000), restaurant.id, customerId)
    .run();
  if (!res.meta.changes) return fail("Client introuvable.");
  refresh(slug);
  return ok("Note enregistrée.");
}

/** Restaurant settings (owners and platform admins). */
export async function settingsAction(slug: string, _: ActionState, data: FormData): Promise<ActionState> {
  const { restaurant, role } = await requireRestaurant(slug);
  if (role === "staff") return fail("Seul le responsable du restaurant peut modifier les réglages.");
  const settings = settingsSchema.safeParse({
    durationMin: str(data, "durationMin"),
    slotStepMin: str(data, "slotStepMin"),
    lastSlotBeforeCloseMin: str(data, "lastSlotBeforeCloseMin"),
    maxPartyOnline: str(data, "maxPartyOnline"),
    minLeadMin: str(data, "minLeadMin"),
    maxAdvanceDays: str(data, "maxAdvanceDays"),
    autoConfirm: data.get("autoConfirm") === "1",
    // Set in the platform admin only: kept as they are.
    thankYou: restaurant.settings.thankYou,
    reviewUrl: restaurant.settings.reviewUrl,
    special: restaurant.settings.special,
  });
  if (!settings.success) return fail("Vérifiez les réglages de réservation.");
  let hoursJson: unknown;
  try {
    hoursJson = JSON.parse(str(data, "hours"));
  } catch {
    return fail("Horaires invalides.");
  }
  const hours = hoursSchema.safeParse(hoursJson);
  if (!hours.success) return fail("Horaires invalides : vérifiez chaque service (ouverture et fermeture).");
  const capacity = Number(str(data, "capacity"));
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 5000) return fail("Capacité invalide.");
  const email = str(data, "reservation_email").toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail("Email de réservation invalide.");
  const rawPhone = str(data, "reservation_phone");
  const phone = rawPhone ? normalizePhone(rawPhone) : "";
  if (phone === null) return fail("Téléphone de réservation invalide.");
  await db()
    .prepare(
      `UPDATE restaurants SET capacity = ?, hours = ?, settings = ?, reservation_email = ?, reservation_phone = NULLIF(?, ''),
         updated_at = datetime('now') WHERE id = ?`,
    )
    .bind(capacity, JSON.stringify(hours.data), JSON.stringify(settings.data), email, phone, restaurant.id)
    .run();
  refresh(slug);
  return ok("Réglages enregistrés.");
}

/** Special nights (button set in the platform admin): the owner adds a date. */
export async function addSpecialDateAction(
  slug: string,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  const { restaurant, role } = await requireRestaurant(slug);
  if (role === "staff") return fail("Seul le responsable du restaurant peut ajouter une date.");
  if (!specialOn(restaurant.settings)) return fail("Ce bouton n'est pas activé pour votre restaurant.");
  const date = str(data, "date");
  const today = zonedNow(new Date(), restaurant.timezone).date;
  if (!isDate(date)) return fail("Choisissez une date.");
  if (date < today) return fail("Cette date est déjà passée.");
  if (date > addDays(today, 366)) return fail("Choisissez une date dans l'année qui vient.");
  await addSpecialDate(db(), restaurant.id, date);
  refresh(slug);
  return ok("Date ajoutée.");
}

/** Removes a special date; bookings already made for it keep their label. */
export async function removeSpecialDateAction(
  slug: string,
  date: string,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  const { restaurant, role } = await requireRestaurant(slug);
  if (role === "staff") return fail("Seul le responsable du restaurant peut retirer une date.");
  if (!isDate(date)) return fail("Date invalide.");
  await removeSpecialDate(db(), restaurant.id, date);
  refresh(slug);
  return ok("Date retirée.");
}
