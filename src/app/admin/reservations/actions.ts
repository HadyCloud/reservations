"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, fail, ok } from "@/core/action-state";
import { requirePlatformAdmin } from "@/core/auth";
import { getClientBySlug, insertClient } from "@/core/clients";
import { encryptSecret } from "@/core/crypto";
import { db, encryptionKey } from "@/core/env";
import { baseUrl } from "@/core/request";
import { isEmail, originOf } from "@/core/validation";
import { canEmail, sendRestaurantEmail } from "@/modules/reservations/email";
import { testEmail, thankYouEmail } from "@/modules/reservations/emails";
import { normalizePhone } from "@/modules/reservations/phone";
import { getRestaurantByClient, type Restaurant } from "@/modules/reservations/repo";
import {
  DEFAULT_SETTINGS,
  hoursSchema,
  isHttpsUrl,
  type Special,
  settingsSchema,
  specialSchema,
} from "@/modules/reservations/settings";
import { inviteMember } from "../invite";
import { clientFor } from "../new-client";

const str = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

type Details = {
  name: string;
  website: string;
  allowedOrigins: string[];
  capacity: number;
  hours: string;
  reservationEmail: string;
  reservationPhone: string;
  emailFrom: string;
  emailFromName: string;
  brevoKey: string;
  /** "Après la visite": day-after thank-you email and the Google review link. */
  thankYou: boolean;
  reviewUrl: string;
  /** "Bouton spécial": special nights (e.g. "Open Wings"); the restaurant adds the dates. */
  special: Special;
};

async function restaurantOf(slug: string): Promise<Restaurant | null> {
  const client = await getClientBySlug(db(), slug);
  return client && getRestaurantByClient(db(), client.id);
}

/** Fields shared by "new restaurant" and "edit restaurant". */
function parseDetails(data: FormData): { ok: true; d: Details } | { ok: false; state: ActionState } {
  const name = str(data, "name");
  if (!name) return { ok: false, state: fail("Le nom est obligatoire.") };
  const website = originOf(str(data, "website"));
  if (!website) return { ok: false, state: fail("Site web invalide (ex. https://www.restaurant.fr).") };
  const allowedOrigins: string[] = [];
  for (const line of str(data, "allowed_origins").split(/\s+/).filter(Boolean)) {
    const o = originOf(line);
    if (!o) return { ok: false, state: fail(`Adresse autorisée invalide : ${line}`) };
    if (o !== website) allowedOrigins.push(o);
  }
  const capacity = Number(str(data, "capacity"));
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 5000)
    return { ok: false, state: fail("Capacité invalide.") };
  let hoursJson: unknown;
  try {
    hoursJson = JSON.parse(str(data, "hours"));
  } catch {
    return { ok: false, state: fail("Horaires invalides.") };
  }
  const hours = hoursSchema.safeParse(hoursJson);
  if (!hours.success) return { ok: false, state: fail("Horaires invalides : vérifiez chaque service.") };
  if (!Object.values(hours.data).some((d) => d.length))
    return { ok: false, state: fail("Ajoutez au moins un service dans les horaires.") };
  const reservationEmail = str(data, "reservation_email").toLowerCase();
  if (!isEmail(reservationEmail)) return { ok: false, state: fail("Email de réservation invalide.") };
  const rawPhone = str(data, "reservation_phone");
  const phone = rawPhone ? normalizePhone(rawPhone) : "";
  if (phone === null) return { ok: false, state: fail("Téléphone invalide.") };
  const emailFrom = str(data, "email_from").toLowerCase();
  if (emailFrom && !isEmail(emailFrom)) return { ok: false, state: fail("Email expéditeur invalide.") };
  const brevoKey = str(data, "brevo_key");
  if (brevoKey.startsWith("xsmtpsib-")) {
    return {
      ok: false,
      state: fail("C'est une clé SMTP. Dans Brevo, créez une clé API (elle commence par xkeysib-)."),
    };
  }
  if (brevoKey && (/\s/.test(brevoKey) || brevoKey.length > 200))
    return { ok: false, state: fail("Clé API Brevo invalide.") };
  const reviewUrl = str(data, "review_url");
  if (reviewUrl && (!isHttpsUrl(reviewUrl) || reviewUrl.length > 500))
    return { ok: false, state: fail("Lien d'avis Google invalide : il doit commencer par https://.") };
  const special = specialSchema.safeParse({
    enabled: str(data, "special_enabled") === "1",
    label: str(data, "special_label"),
    description: str(data, "special_description"),
    sittings: (str(data, "special_sittings") || "19:00-23:00")
      .split(/[,;\n]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [open = "", close = ""] = part.split(/\s*[-–]\s*/);
        const hhmm = (t: string) =>
          /^\d{1,2}h?$/.test(t)
            ? `${t.replace("h", "").padStart(2, "0")}:00`
            : t.replace("h", ":").padStart(5, "0");
        return { open: hhmm(open), close: hhmm(close) };
      }),
    startOnly: str(data, "special_start_only") === "1",
  });
  if (!special.success) {
    const issue = special.error.issues[0];
    return {
      ok: false,
      state: fail(
        issue?.path[0] === "label"
          ? "Bouton spécial : donnez-lui un nom (ex. Open Wings)."
          : "Bouton spécial : vérifiez les horaires (ex. 19:00-20:30, 21:00-22:30).",
      ),
    };
  }
  return {
    ok: true,
    d: {
      name,
      website,
      allowedOrigins: [...new Set(allowedOrigins)],
      capacity,
      hours: JSON.stringify(hours.data),
      reservationEmail,
      reservationPhone: phone,
      emailFrom,
      emailFromName: str(data, "email_from_name"),
      brevoKey,
      thankYou: str(data, "thank_you") === "1",
      reviewUrl,
      special: special.data,
    },
  };
}

export async function createRestaurantAction(_: ActionState, data: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const p = parseDetails(data);
  if (!p.ok) return p.state;
  const d = p.d;
  const target = await clientFor({ existing: str(data, "client"), slug: str(data, "slug"), name: d.name });
  if (!target.ok) return fail(target.message);
  const { slug } = target;
  const database = db();
  if (target.client && (await getRestaurantByClient(database, target.client.id))) {
    return fail(`${target.client.name} a déjà les réservations.`);
  }
  // A client who already has an account keeps it: nobody else to invite.
  const ownerEmail = str(data, "owner_email").toLowerCase();
  if (ownerEmail ? !isEmail(ownerEmail) : !target.client) return fail("Email du restaurateur invalide.");
  const brevoEnc = d.brevoKey ? await encryptSecret(d.brevoKey, encryptionKey()) : null;
  const duration = settingsSchema.shape.durationMin.safeParse(str(data, "durationMin"));
  const settings = {
    ...DEFAULT_SETTINGS,
    durationMin: duration.success ? duration.data : DEFAULT_SETTINGS.durationMin,
    thankYou: d.thankYou,
    reviewUrl: d.reviewUrl,
    special: d.special,
  };
  // The client and its booking service, together or not at all.
  await database.batch([
    target.client
      ? database.prepare("UPDATE clients SET name = ? WHERE slug = ?").bind(d.name, slug)
      : insertClient(database, { slug, name: d.name }),
    database
      .prepare(
        `INSERT INTO restaurants (client_id, slug, name, website, allowed_origins, capacity, hours, settings,
           reservation_email, reservation_phone, email_from, email_from_name, brevo_key_enc)
         VALUES ((SELECT id FROM clients WHERE slug = ?1), ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULLIF(?9, ''),
           NULLIF(?10, ''), NULLIF(?11, ''), ?12)`,
      )
      .bind(
        slug,
        d.name,
        d.website,
        JSON.stringify(d.allowedOrigins),
        d.capacity,
        d.hours,
        JSON.stringify(settings),
        d.reservationEmail,
        d.reservationPhone,
        d.emailFrom,
        d.emailFromName,
        brevoEnc,
      ),
  ]);
  const client = await getClientBySlug(database, slug);
  if (!client) return fail("Création impossible.");
  revalidatePath("/admin", "layout");
  if (!ownerEmail) redirect(`/admin/reservations/${slug}?created=1`);
  const member = await inviteMember(client, {
    email: ownerEmail,
    name: str(data, "owner_name"),
    role: "owner",
  });
  // The activation link is never put in a URL: when it could not be emailed, the admin generates it on the next page.
  redirect(
    `/admin/reservations/${slug}?created=1&invite=${member.emailed ? "sent" : member.link ? "manual" : "existing"}`,
  );
}

export async function updateRestaurantAction(
  slug: string,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  await requirePlatformAdmin();
  const database = db();
  const restaurant = await restaurantOf(slug);
  if (!restaurant) return fail("Restaurant introuvable.");
  const p = parseDetails(data);
  if (!p.ok) return p.state;
  const d = p.d;
  const removeKey = str(data, "remove_brevo_key") === "1";
  const brevoEnc = removeKey
    ? null
    : d.brevoKey
      ? await encryptSecret(d.brevoKey, encryptionKey())
      : restaurant.brevo_key_enc;
  await database.batch([
    database
      .prepare(
        `UPDATE restaurants SET name = ?, website = ?, allowed_origins = ?, capacity = ?, hours = ?, reservation_email = ?,
           reservation_phone = NULLIF(?, ''), email_from = NULLIF(?, ''), email_from_name = NULLIF(?, ''), brevo_key_enc = ?,
           settings = ?, active = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(
        d.name,
        d.website,
        JSON.stringify(d.allowedOrigins),
        d.capacity,
        d.hours,
        d.reservationEmail,
        d.reservationPhone,
        d.emailFrom,
        d.emailFromName,
        brevoEnc,
        JSON.stringify({
          ...restaurant.settings,
          thankYou: d.thankYou,
          reviewUrl: d.reviewUrl,
          special: d.special,
        }),
        str(data, "active") === "1" ? 1 : 0,
        restaurant.id,
      ),
    // The client carries the same name (top bar, list of the restaurateur's establishments).
    database.prepare("UPDATE clients SET name = ? WHERE slug = ?").bind(d.name, slug),
  ]);
  revalidatePath("/admin", "layout");
  revalidatePath(`/app/${slug}`, "layout");
  return ok("Restaurant enregistré.");
}

export async function testEmailAction(slug: string, _: ActionState, data: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const restaurant = await restaurantOf(slug);
  if (!restaurant) return fail("Restaurant introuvable.");
  if (!canEmail(restaurant))
    return fail("Renseignez d'abord l'email expéditeur et la clé API Brevo, puis enregistrez.");
  const to = str(data, "to").toLowerCase() || restaurant.reservation_email;
  if (str(data, "kind") === "thank_you") {
    // The day-after email as a customer gets it; its unsubscribe link is a dummy one.
    const sample = thankYouEmail({
      restaurantName: restaurant.name,
      firstName: "Camille",
      lang: "fr",
      reviewUrl: restaurant.settings.reviewUrl || null,
      unsubscribeUrl: `${await baseUrl()}/desinscription/exemple?lang=fr`,
    });
    const sent = await sendRestaurantEmail(restaurant, { email: to }, sample);
    if (!sent.ok) return fail(sent.error);
    return ok(
      restaurant.settings.reviewUrl
        ? `Exemple du remerciement envoyé à ${to}.`
        : `Exemple du remerciement envoyé à ${to}, sans bouton d'avis : ajoutez le lien Google dans la fiche.`,
    );
  }
  const res = await sendRestaurantEmail(restaurant, { email: to }, testEmail(restaurant.name));
  return res.ok ? ok(`Email de test envoyé à ${to}. Vérifiez aussi les spams.`) : fail(res.error);
}
