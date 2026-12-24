import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";

/** Deletes expired sessions, used or expired one-time tokens, and stale rate-limit counters. */
export function expiredRows(db: D1Database, now: Date): D1PreparedStatement[] {
  const ts = now.getTime();
  return [
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(ts),
    db.prepare("DELETE FROM tokens WHERE expires_at < ? OR used_at IS NOT NULL").bind(ts),
    db.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(ts - 24 * 60 * 60 * 1000),
  ];
}
