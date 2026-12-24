import type { D1Database } from "@cloudflare/workers-types";

declare global {
  interface CloudflareEnv {
    DB: D1Database;
    /** Base64, 32 bytes. Encrypts each restaurant's Brevo API key. */
    ENCRYPTION_KEY?: string;
    /** Long random string. Keys the HMAC of session and invitation tokens. */
    SESSION_SECRET?: string;
    /** One-time code that unlocks /setup (creation of the first platform admin). */
    SETUP_TOKEN?: string;
    TURNSTILE_SITE_KEY?: string;
    TURNSTILE_SECRET_KEY?: string;
    /** Public URL of the platform (emails, embed code). Falls back to the request origin. */
    PUBLIC_URL?: string;
    /** "1" in the local end-to-end tests only: emails are logged instead of sent. */
    EMAIL_DRY_RUN?: string;
    /** Local end-to-end tests only: a fake GitHub, for the API and for the page that creates the GitHub App. */
    GITHUB_API_URL?: string;
    GITHUB_WEB_URL?: string;
  }
}
