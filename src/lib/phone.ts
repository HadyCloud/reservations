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
