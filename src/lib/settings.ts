import { z } from "zod";
import { isTime, toMinutes, type Weekday } from "./time";

export type ServiceWindow = { open: string; close: string };
/** Opening hours per weekday, 0 = Sunday. A day without windows is closed. */
export type WeekHours = Record<Weekday, ServiceWindow[]>;

export const WEEKDAYS: Weekday[] = [1, 2, 3, 4, 5, 6, 0]; // display order, Monday first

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
};

export const DEFAULT_SETTINGS: Settings = {
  durationMin: 90,
  slotStepMin: 30,
  lastSlotBeforeCloseMin: 60,
  maxPartyOnline: 10,
  minLeadMin: 120,
  maxAdvanceDays: 60,
  autoConfirm: true,
};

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
});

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
