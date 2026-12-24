import { fullName } from "./names";

// customers.phone is required and unique per restaurant (the table cannot be rebuilt safely: reservations
// reference it with ON DELETE CASCADE). A customer who left no number is therefore keyed by email and name,
// the way anonymised customers are keyed by "anon-<id>". Never show such a key: use realPhone().
const NO_PHONE_KEY = "email:";

/** Stored key of a customer without a phone number: unique per email and name. */
export function emailKey(email: string, firstName: string, lastName: string): string {
  return `${NO_PHONE_KEY}${email.trim().toLowerCase()}|${fullName(firstName, lastName).toLowerCase()}`;
}

/** The real number behind a stored customers.phone, or null (none given, or anonymised). */
export function realPhone(stored: string | null | undefined): string | null {
  if (!stored || stored.startsWith(NO_PHONE_KEY) || stored.startsWith("anon-")) return null;
  return stored;
}

/** Is this stored value the key of a customer without a number? */
export function isEmailKey(stored: string): boolean {
  return stored.startsWith(NO_PHONE_KEY);
}

/**
 * Normalises a phone number to E.164 ("+33612345678"). French national numbers ("06 12 34 56 78")
 * are assumed when there is no country code. Returns null when it does not look like a phone number.
 */
export function normalizePhone(input: string, defaultCountryCode = "33"): string | null {
  let s = input.trim().replace(/[\s.\-()/]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  else if (/^0\d{9}$/.test(s)) s = `+${defaultCountryCode}${s.slice(1)}`;
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}

/** "+33612345678" → "06 12 34 56 78"; other countries stay international. */
export function formatPhone(e164: string): string {
  const fr = /^\+33(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(e164);
  return fr ? `0${fr.slice(1).join(" ")}` : e164;
}

/** Digits only, for wa.me links. */
export function phoneDigits(e164: string): string {
  return e164.replace(/\D/g, "");
}
