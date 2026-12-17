import { z } from "zod";
import { splitName } from "./names";
import { normalizePhone } from "./phone";
import { isDate, isTime } from "./time";

export const LANGS = ["fr", "en", "ar"] as const;
export type Lang = (typeof LANGS)[number];

export function parseLang(value: string | null | undefined): Lang {
  return LANGS.includes(value as Lang) ? (value as Lang) : "fr";
}

const name = z.string().trim().min(1).max(60);
/** A phone number is optional: empty gives null, anything else must look like a number. */
const optionalPhone = z
  .string()
  .trim()
  .max(40)
  .optional()
  .default("")
  .transform((v, ctx) => {
    if (!v) return null;
    const n = normalizePhone(v);
    if (!n) ctx.addIssue({ code: "custom", message: "phone" });
    return n;
  });

/**
 * Public booking request (from the form on the restaurant's site): one "name" field (first and last name
 * together), a required email, an optional phone number and an optional note.
 */
export const bookingRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    phone: optionalPhone,
    email: z.string().trim().toLowerCase().email().max(120),
    date: z.string().refine(isDate),
    time: z.string().refine(isTime),
    partySize: z.coerce.number().int().min(1).max(100),
    note: z.string().trim().max(500).optional().default(""),
    lang: z.enum(LANGS).default("fr"),
    turnstileToken: z.string().max(4096).optional().default(""),
    /** Booked with the restaurant's special-night button ("Open Wings"). */
    special: z.boolean().optional().default(false),
    /** Honeypot: humans never see this field. */
    company: z.string().max(0).optional().default(""),
  })
  .transform(({ name: full, ...rest }) => ({ ...rest, ...splitName(full) }));
export type BookingRequest = z.infer<typeof bookingRequestSchema>;

/** Booking created or edited by the restaurant (phone booking, edit). */
export const staffBookingSchema = z
  .object({
    firstName: name,
    // Online bookings may come with a single word as the name.
    lastName: z.string().trim().max(60).optional().default(""),
    phone: optionalPhone,
    email: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(120)]).default(""),
    date: z.string().refine(isDate, "Date invalide"),
    time: z.string().refine(isTime, "Heure invalide"),
    partySize: z.coerce.number().int().min(1).max(500),
    note: z.string().trim().max(500).optional().default(""),
    lang: z.enum(LANGS).default("fr"),
  })
  // A customer is identified by a phone number or an email.
  .refine((b) => b.phone !== null || b.email !== "", { path: ["phone"], message: "contact" });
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
