"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, fail, ok } from "@/core/action-state";
import { createUserToken, requirePlatformAdmin } from "@/core/auth";
import { encryptSecret } from "@/core/crypto";
import { db, encryptionKey } from "@/core/env";
import { baseUrl } from "@/core/request";
import { originOf, slugify } from "@/core/validation";
import { canEmail, sendRestaurantEmail } from "@/modules/reservations/email";
import { inviteEmail, testEmail, thankYouEmail } from "@/modules/reservations/emails";
import { normalizePhone } from "@/modules/reservations/phone";
import { getRestaurantBySlug, type Restaurant } from "@/modules/reservations/repo";
import {
  DEFAULT_SETTINGS,
  hoursSchema,
  isHttpsUrl,
  type Special,
  settingsSchema,
  specialSchema,
} from "@/modules/reservations/settings";

const str = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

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

/**
 * Creates the user if needed and gives them access to the restaurant. A user without a password gets an
 * activation link, emailed through the restaurant's Brevo when possible, otherwise returned to show the admin.
 */
async function addMember(
  restaurant: Restaurant,
  email: string,
  name: string,
  role: "owner" | "staff",
): Promise<{ link: string | null; emailed: boolean }> {
  const database = db();
  const user = await database
    .prepare(
      `INSERT INTO users (email, name) VALUES (?, NULLIF(?, ''))
       ON CONFLICT (email) DO UPDATE SET name = COALESCE(users.name, excluded.name)
       RETURNING id, password_hash`,
    )
    .bind(email, name)
    .first<{ id: number; password_hash: string | null }>();
  if (!user) throw new Error("User upsert failed");
  await database
    .prepare(
      "INSERT INTO memberships (user_id, restaurant_id, role) VALUES (?, ?, ?) ON CONFLICT (user_id, restaurant_id) DO UPDATE SET role = excluded.role",
    )
    .bind(user.id, restaurant.id, role)
    .run();
  if (user.password_hash) return { link: null, emailed: false };
  const link = `${await baseUrl()}/invite/${await createUserToken(user.id, "invite")}`;
  const sent = canEmail(restaurant)
    ? await sendRestaurantEmail(restaurant, { email, name }, inviteEmail(restaurant.name, link))
    : { ok: false };
  return { link, emailed: sent.ok };
}

export async function createRestaurantAction(_: ActionState, data: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const p = parseDetails(data);
  if (!p.ok) return p.state;
  const d = p.d;
  const slug = slugify(str(data, "slug") || d.name);
  if (!slug) return fail("Identifiant invalide.");
  const ownerEmail = str(data, "owner_email").toLowerCase();
  if (!isEmail(ownerEmail)) return fail("Email du restaurateur invalide.");
  const database = db();
  if (await database.prepare("SELECT 1 AS x FROM restaurants WHERE slug = ?").bind(slug).first()) {
    return fail(`L'identifiant « ${slug} » est déjà pris : choisissez-en un autre.`);
  }
  const brevoEnc = d.brevoKey ? await encryptSecret(d.brevoKey, encryptionKey()) : null;
  const duration = settingsSchema.shape.durationMin.safeParse(str(data, "durationMin"));
  const settings = {
    ...DEFAULT_SETTINGS,
    durationMin: duration.success ? duration.data : DEFAULT_SETTINGS.durationMin,
    thankYou: d.thankYou,
    reviewUrl: d.reviewUrl,
    special: d.special,
  };
  await database
    .prepare(
      `INSERT INTO restaurants (slug, name, website, allowed_origins, capacity, hours, settings, reservation_email,
         reservation_phone, email_from, email_from_name, brevo_key_enc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), NULLIF(?, ''), ?)`,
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
    )
    .run();
  const restaurant = await getRestaurantBySlug(database, slug);
  if (!restaurant) return fail("Création impossible.");
  const member = await addMember(restaurant, ownerEmail, str(data, "owner_name"), "owner");
  revalidatePath("/admin");
  // The activation link is never put in a URL: when it could not be emailed, the admin generates it on the next page.
  redirect(
    `/admin/${slug}?created=1&invite=${member.emailed ? "sent" : member.link ? "manual" : "existing"}`,
  );
}

export async function updateRestaurantAction(
  slug: string,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  await requirePlatformAdmin();
  const database = db();
  const restaurant = await getRestaurantBySlug(database, slug);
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
  await database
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
    )
    .run();
  revalidatePath("/admin", "layout");
  revalidatePath(`/app/${slug}`, "layout");
  return ok("Restaurant enregistré.");
}

export async function testEmailAction(slug: string, _: ActionState, data: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const restaurant = await getRestaurantBySlug(db(), slug);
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

export async function addMemberAction(slug: string, _: ActionState, data: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const restaurant = await getRestaurantBySlug(db(), slug);
  if (!restaurant) return fail("Restaurant introuvable.");
  const email = str(data, "email").toLowerCase();
  if (!isEmail(email)) return fail("Email invalide.");
  const role = str(data, "role") === "staff" ? "staff" : "owner";
  const m = await addMember(restaurant, email, str(data, "name"), role);
  revalidatePath(`/admin/${slug}`);
  if (!m.link) return ok(`${email} a maintenant accès à ${restaurant.name} (compte déjà activé).`);
  if (m.emailed) return ok(`Invitation envoyée par email à ${email}.`);
  return ok(`Compte créé. Envoyez ce lien d'activation à ${email} (valable 14 jours) :`, m.link);
}

export async function inviteLinkAction(
  slug: string,
  userId: number,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  await requirePlatformAdmin();
  const database = db();
  const restaurant = await getRestaurantBySlug(database, slug);
  if (!restaurant) return fail("Restaurant introuvable.");
  const member = await database
    .prepare(
      "SELECT u.email, u.password_hash FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.user_id = ? AND m.restaurant_id = ?",
    )
    .bind(userId, restaurant.id)
    .first<{ email: string; password_hash: string | null }>();
  if (!member) return fail("Membre introuvable.");
  const purpose = member.password_hash ? "reset" : "invite";
  const link = `${await baseUrl()}/invite/${await createUserToken(userId, purpose)}`;
  return ok(
    purpose === "invite"
      ? `Lien d'activation pour ${member.email}, valable 14 jours (les liens précédents ne marchent plus) :`
      : `Lien pour choisir un nouveau mot de passe, pour ${member.email}, valable 2 heures :`,
    link,
  );
}

export async function removeMemberAction(
  slug: string,
  userId: number,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  await requirePlatformAdmin();
  const database = db();
  const restaurant = await getRestaurantBySlug(database, slug);
  if (!restaurant) return fail("Restaurant introuvable.");
  await database
    .prepare("DELETE FROM memberships WHERE user_id = ? AND restaurant_id = ?")
    .bind(userId, restaurant.id)
    .run();
  // Someone left with no restaurant at all is signed out (platform admins excepted).
  await database
    .prepare(
      `DELETE FROM sessions WHERE user_id = ?1 AND NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = ?1)
       AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?1 AND is_platform_admin = 1)`,
    )
    .bind(userId)
    .run();
  revalidatePath(`/admin/${slug}`);
  return ok("Accès retiré.");
}
