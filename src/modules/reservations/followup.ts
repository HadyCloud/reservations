import type { D1Database } from "@cloudflare/workers-types";
import { hmac, safeEqual } from "@/core/crypto";
import { addDays, zonedNow } from "@/core/time";
import { canEmail, sendRestaurantEmail } from "./email";
import { thankYouEmail } from "./emails";
import { fullName } from "./names";
import { logEvent, type RestaurantRow, toRestaurant } from "./repo";
import type { Lang } from "./validation";

/** Daily at 10:00 UTC (11:00 in Paris in winter, noon in summer): see wrangler.jsonc. */
export const THANK_YOU_CRON = "0 10 * * *";

/** Stateless unsubscribe link token: "<customer id>.<signature>" (no table, nothing to expire). */
export async function unsubscribeToken(secret: string, customerId: number): Promise<string> {
  return `${customerId}.${(await hmac(secret, `unsubscribe:${customerId}`)).slice(0, 32)}`;
}

/** The customer id if the token was signed by us, else null. */
export async function verifyUnsubscribeToken(secret: string, token: string): Promise<number | null> {
  const m = /^(\d{1,12})\.[0-9a-f]{32}$/.exec(token);
  if (!m) return null;
  const id = Number(m[1]);
  return safeEqual(await unsubscribeToken(secret, id), token) ? id : null;
}

type Candidate = {
  id: number;
  lang: string | null;
  customer_id: number;
  first_name: string;
  last_name: string;
  email: string;
};

export type ThankYouDeps = {
  db: D1Database;
  encryptionKey: string;
  sessionSecret: string;
  /** Platform address for the unsubscribe links, without a trailing slash. */
  publicUrl: string;
  now?: Date;
  dryRun?: boolean;
  /** Injected in unit tests. */
  send?: typeof sendRestaurantEmail;
};

/**
 * Day-after thank-you emails, for every active restaurant that turned them on (platform admin) and can send
 * emails: confirmed bookings of the last two days (yesterday, plus the day before in case a run was missed),
 * customer with an email who did not unsubscribe, not thanked yet. Each booking is claimed before sending,
 * so a booking is never thanked twice; a failed send is released and retried on the next run.
 */
export async function sendThankYous(deps: ThankYouDeps): Promise<{ sent: number; failed: number }> {
  const send = deps.send ?? sendRestaurantEmail;
  const now = deps.now ?? new Date();
  const { results: rows } = await deps.db
    .prepare("SELECT * FROM restaurants WHERE active = 1")
    .all<RestaurantRow>();
  let sent = 0;
  let failed = 0;
  for (const r of rows.map(toRestaurant)) {
    if (!r.settings.thankYou || !canEmail(r)) continue;
    const today = zonedNow(now, r.timezone).date;
    const { results: bookings } = await deps.db
      .prepare(
        `SELECT r.id, r.lang, c.id AS customer_id, c.first_name, c.last_name, c.email
         FROM reservations r JOIN customers c ON c.id = r.customer_id
         WHERE r.restaurant_id = ? AND r.status = 'confirmed' AND r.thanked_at IS NULL
           AND r.date BETWEEN ? AND ? AND c.email IS NOT NULL AND c.email <> '' AND c.email_opt_out = 0
         ORDER BY r.date, r.start_min
         LIMIT 250`,
      )
      .bind(r.id, addDays(today, -2), addDays(today, -1))
      .all<Candidate>();
    const thanked = new Set<number>(); // one email per customer and run, even with two bookings
    for (const b of bookings) {
      const claim = await deps.db
        .prepare("UPDATE reservations SET thanked_at = datetime('now') WHERE id = ? AND thanked_at IS NULL")
        .bind(b.id)
        .run();
      if (!claim.meta.changes) continue;
      if (!thanked.has(b.customer_id)) {
        const lang: Lang = b.lang === "en" || b.lang === "ar" ? b.lang : "fr";
        const token = await unsubscribeToken(deps.sessionSecret, b.customer_id);
        const res = await send(
          r,
          { email: b.email, name: fullName(b.first_name, b.last_name) },
          thankYouEmail({
            restaurantName: r.name,
            firstName: b.first_name,
            lang,
            reviewUrl: r.settings.reviewUrl || null,
            unsubscribeUrl: `${deps.publicUrl}/desinscription/${token}?lang=${lang}`,
          }),
          { encryptionKey: deps.encryptionKey, dryRun: deps.dryRun },
        );
        if (!res.ok) {
          failed++;
          console.error(`[thank-you] ${r.slug} booking ${b.id}: ${res.error}`);
          await deps.db.prepare("UPDATE reservations SET thanked_at = NULL WHERE id = ?").bind(b.id).run();
          continue;
        }
        sent++;
        thanked.add(b.customer_id);
      }
      await logEvent(deps.db, b.id, null, "thanked");
    }
  }
  return { sent, failed };
}
