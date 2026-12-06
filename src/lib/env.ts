import type { D1Database } from "@cloudflare/workers-types";
import { getCloudflareContext } from "@opennextjs/cloudflare";

export function env(): CloudflareEnv {
  return getCloudflareContext().env;
}

export function db(): D1Database {
  return env().DB;
}

/** Runs work after the response is sent (emails), without delaying the visitor. */
export function afterResponse(work: Promise<unknown>): void {
  const guarded = work.catch((e) => console.error("[background]", e));
  try {
    getCloudflareContext().ctx.waitUntil(guarded);
  } catch {
    void guarded;
  }
}

const DEV = process.env.NODE_ENV !== "production";

/** HMAC key for session and invitation tokens. */
export function sessionSecret(): string {
  const s = env().SESSION_SECRET;
  if (s) return s;
  if (DEV) return "dev-only-session-secret";
  throw new Error("SESSION_SECRET is not set (Cloudflare → Settings → Variables and Secrets)");
}

/** AES key for the restaurants' Brevo API keys. */
export function encryptionKey(): string {
  const k = env().ENCRYPTION_KEY;
  if (k) return k;
  if (DEV) return "ZGV2LW9ubHktZW5jcnlwdGlvbi1rZXktMzJieXRlcyE="; // "dev-only-encryption-key-32bytes!"
  throw new Error("ENCRYPTION_KEY is not set (Cloudflare → Settings → Variables and Secrets)");
}

/** Cloudflare's always-pass test key when no real key is configured (local dev, first deploy). */
export function turnstileSiteKey(): string | null {
  return env().TURNSTILE_SITE_KEY || (DEV ? "1x00000000000000000000AA" : null);
}
