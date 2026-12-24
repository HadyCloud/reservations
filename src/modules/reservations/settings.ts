import { z } from "zod";
import { isTime, toMinutes, type Weekday } from "@/core/time";

export type ServiceWindow = { open: string; close: string };
/** Opening hours per weekday, 0 = Sunday. A day without windows is closed. */
export type WeekHours = Record<Weekday, ServiceWindow[]>;

export const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 0]; // display order, Monday first

/**
 * The restaurant's custom booking button for special nights (e.g. "Open Wings"), set in the platform admin.
 * The restaurant adds the dates (special_dates); on those dates its hours are kept for the special night.
 */
export type Special = {
  enabled: boolean;
  /** Name of the button and of the night, as the customer reads it. */
  label: string;
  /** One line shown under the button ("" = none). */
  description: string;
  /** Services of every special night (e.g. 19:00–20:30 and 21:00–22:30). */
  sittings: ServiceWindow[];
  /** Book only at the start of each service (19:00, 21:00) instead of every slot step. */
  startOnly: boolean;
};

export const DEFAULT_SPECIAL: Special = {
  enabled: false,
  label: "",
  description: "",
  sittings: [{ open: "19:00", close: "23:00" }],
  startOnly: false,
};

export type Settings = {
  /** How long a table is held. */
  durationMin: number;
  /** Interval between bookable times. */
  slotStepMin: number;
  /** Last bookable time = closing time minus this. */
  lastSlotBeforeCloseMin: number;
  /** Bigger groups are asked to get in touch. */
  maxPartyOnline: number;
  /** Earliest booking, from now. */
  minLeadMin: number;
  /** Latest booking date, from today. */
  maxAdvanceDays: number;
  /** Online bookings are confirmed at once; when off, each request waits for the restaurant's answer. */
  autoConfirm: boolean;
  /** Day-after thank-you email to every customer who came (set in the platform admin). */
  thankYou: boolean;
  /** The restaurant's "write a Google review" link, shown in the thank-you email ("" = none). */
  reviewUrl: string;
  /** Custom button for special nights (platform admin). */
  special: Special;
};

export const DEFAULT_SETTINGS: Settings = {
  durationMin: 90,
  slotStepMin: 30,
  lastSlotBeforeCloseMin: 60,
  maxPartyOnline: 10,
  minLeadMin: 120,
  maxAdvanceDays: 60,
  autoConfirm: true,
  thankYou: false,
  reviewUrl: "",
  special: DEFAULT_SPECIAL,
};

const sittingSchema = z
  .object({
    open: z.string().refine(isTime, "Heure invalide"),
    close: z.string().refine(isTime, "Heure invalide"),
  })
  .refine((w) => toMinutes(w.open) !== toMinutes(w.close), "Début et fin identiques");

export const specialSchema = z.preprocess(
  // Saved before several services existed: one {open, close}.
  (v) =>
    v && typeof v === "object" && !("sittings" in v) && "open" in v && "close" in v
      ? { ...v, sittings: [{ open: (v as { open: unknown }).open, close: (v as { close: unknown }).close }] }
      : v,
  z
    .object({
      enabled: z.boolean(),
      label: z.string().trim().max(40),
      description: z.string().trim().max(160),
      sittings: z.array(sittingSchema).min(1, "Au moins un service").max(4),
      startOnly: z.boolean().default(false),
    })
    .refine((v) => !v.enabled || v.label.length >= 2, {
      message: "Nom du bouton obligatoire",
      path: ["label"],
    }),
);

export const settingsSchema = z.object({
  durationMin: z.coerce.number().int().min(15).max(480),
  slotStepMin: z.coerce
    .number()
    .int()
    .refine((v) => [15, 30, 60].includes(v), "15, 30 ou 60 minutes"),
  lastSlotBeforeCloseMin: z.coerce.number().int().min(0).max(240),
  maxPartyOnline: z.coerce.number().int().min(1).max(100),
  minLeadMin: z.coerce
    .number()
    .int()
    .min(0)
    .max(7 * 24 * 60),
  maxAdvanceDays: z.coerce.number().int().min(1).max(365),
  autoConfirm: z.boolean(),
  thankYou: z.boolean(),
  reviewUrl: z
    .string()
    .max(500)
    .refine((v) => v === "" || isHttpsUrl(v), "Adresse https attendue"),
  special: specialSchema,
});

/** An absolute https:// address (used for the Google review link). */
export function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const windowSchema = z
  .object({ open: z.string().refine(isTime), close: z.string().refine(isTime) })
  .refine((w) => toMinutes(w.close) !== toMinutes(w.open), "Ouverture et fermeture identiques");

export const hoursSchema = z.object({
  0: z.array(windowSchema).max(4),
  1: z.array(windowSchema).max(4),
  2: z.array(windowSchema).max(4),
  3: z.array(windowSchema).max(4),
  4: z.array(windowSchema).max(4),
  5: z.array(windowSchema).max(4),
  6: z.array(windowSchema).max(4),
});

export function parseSettings(json: string | null | undefined): Settings {
  try {
    const parsed = settingsSchema.partial().safeParse(JSON.parse(json || "{}"));
    return { ...DEFAULT_SETTINGS, ...(parsed.success ? parsed.data : {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function emptyHours(): WeekHours {
  return { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
}

export function parseHours(json: string | null | undefined): WeekHours {
  try {
    const parsed = hoursSchema.safeParse(JSON.parse(json || "{}"));
    return parsed.success ? (parsed.data as WeekHours) : emptyHours();
  } catch {
    return emptyHours();
  }
}
