import type { D1Database } from "@cloudflare/workers-types";

/**
 * Monthly clean-up (cron in worker.ts):
 * - anonymises customers with no booking in the last 3 years (GDPR: no longer needed to manage bookings),
 * - deletes expired sessions, used or expired one-time tokens, and stale rate-limit counters.
 */
export async function monthlyCleanup(db: D1Database, now = new Date()): Promise<{ anonymized: number }> {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 3);
  const cutoffDate = cutoff.toISOString().slice(0, 10);
  const res = await db
    .prepare(
      `UPDATE customers SET first_name = 'Client', last_name = 'anonymisé', phone = 'anon-' || id,
         email = NULL, internal_note = NULL, updated_at = datetime('now')
       WHERE phone NOT LIKE 'anon-%'
         AND COALESCE((SELECT MAX(r.date) FROM reservations r WHERE r.customer_id = customers.id),
                      substr(customers.created_at, 1, 10)) < ?`,
    )
    .bind(cutoffDate)
    .run();
  const ts = now.getTime();
  await db.batch([
    db.prepare(
      `UPDATE reservations SET note = NULL
       WHERE note IS NOT NULL AND customer_id IN (SELECT id FROM customers WHERE phone LIKE 'anon-%')`,
    ),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(ts),
    db.prepare("DELETE FROM tokens WHERE expires_at < ? OR used_at IS NOT NULL").bind(ts),
    db.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(ts - 24 * 60 * 60 * 1000),
  ]);
  return { anonymized: res.meta.changes ?? 0 };
}
