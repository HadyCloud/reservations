import { z } from "zod";
import { normalizePhone } from "./phone";
import { isDate, isTime } from "./time";

export const LANGS = ["fr", "en", "ar"] as const;
export type Lang = (typeof LANGS)[number];

export function parseLang(value: string | null | undefined): Lang {
  return LANGS.includes(value as Lang) ? (value as Lang) : "fr";
}

const name = z.string().trim().min(1).max(60);
const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizePhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "phone" });
    return n ?? "";
  });

/** Public booking request (from the form on the restaurant's site). */
export const bookingRequestSchema = z.object({
  firstName: name,
  lastName: name,
  phone,
  email: z.string().trim().toLowerCase().email().max(120),
  date: z.string().refine(isDate),
  time: z.string().refine(isTime),
  partySize: z.coerce.number().int().min(1).max(100),
  note: z.string().trim().max(500).optional().default(""),
  lang: z.enum(LANGS).default("fr"),
  turnstileToken: z.string().max(4096).optional().default(""),
  /** Honeypot: humans never see this field. */
  company: z.string().max(0).optional().default(""),
});
export type BookingRequest = z.infer<typeof bookingRequestSchema>;

/** Booking created or edited by the restaurant (phone booking, edit). */
export const staffBookingSchema = z.object({
  firstName: name,
  lastName: name,
  phone,
  email: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(120)]).default(""),
  date: z.string().refine(isDate, "Date invalide"),
  time: z.string().refine(isTime, "Heure invalide"),
  partySize: z.coerce.number().int().min(1).max(500),
  note: z.string().trim().max(500).optional().default(""),
  lang: z.enum(LANGS).default("fr"),
});
export type StaffBooking = z.infer<typeof staffBookingSchema>;

export const passwordSchema = z.string().min(10, "10 caractères minimum").max(200);

/** "https://www.maison-l.fr/menu" → "https://www.maison-l.fr" (null if not an http(s) URL). */
export function originOf(url: string): string | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}
