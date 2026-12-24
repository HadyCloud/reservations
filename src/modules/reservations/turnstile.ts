import { env } from "@/core/env";

/**
 * Verifies a Turnstile token server-side. Without a secret key configured (local dev, before setup)
 * verification is skipped; the honeypot and the rate limit still apply.
 */
export async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  const secret = env().TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;
  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (ip !== "unknown") body.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (e) {
    console.error("[turnstile]", e);
    return false;
  }
}

/** Cloudflare's always-pass test key when no real key is configured (local dev, first deploy). */
export function turnstileSiteKey(): string | null {
  return (
    env().TURNSTILE_SITE_KEY || (process.env.NODE_ENV !== "production" ? "1x00000000000000000000AA" : null)
  );
}
