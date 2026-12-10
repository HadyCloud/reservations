import type { ServiceWindow, Settings, WeekHours } from "./settings";
import { addDays, fromMinutes, toMinutes, weekdayOf } from "./time";

export type Slot = {
  /** Minutes since midnight. */
  min: number;
  time: string;
  /** Index of the service window (0 = first service of the day, usually lunch). */
  service: number;
};

export function windowsFor(date: string, hours: WeekHours): ServiceWindow[] {
  return hours[weekdayOf(date)] ?? [];
}

/** Close time in minutes; a close time at or before the opening time means "after midnight". */
export function closeMinutes(w: ServiceWindow): number {
  const open = toMinutes(w.open);
  const close = toMinutes(w.close);
  return close <= open ? close + 1440 : close;
}

/**
 * Bookable times of a day: from each opening time to (closing time − lastSlotBeforeCloseMin), every slotStepMin.
 * Times after midnight are not offered (they would belong to the next calendar day).
 */
export function slotsForDate(date: string, hours: WeekHours, settings: Settings): Slot[] {
  const slots: Slot[] = [];
  windowsFor(date, hours).forEach((w, service) => {
    const last = closeMinutes(w) - settings.lastSlotBeforeCloseMin;
    for (let min = toMinutes(w.open); min <= last && min < 1440; min += settings.slotStepMin) {
      if (!slots.some((s) => s.min === min)) slots.push({ min, time: fromMinutes(min), service });
    }
  });
  return slots.sort((a, b) => a.min - b.min);
}

/** Customers only ever see two moments of the day: before 16:00 is "Midi", from 16:00 on "Soir". */
export type Period = "lunch" | "dinner";
const EVENING_FROM_MIN = 16 * 60;

export function periodOf(min: number): Period {
  return min < EVENING_FROM_MIN ? "lunch" : "dinner";
}

export type HoursPart = { period: Period | null; windows: ServiceWindow[] };

/**
 * Opening hours as the customer reads them: one part per period, however the restaurant split its services
 * (11h30–13h and 13h30–15h are both "Midi"). A service that runs across 16:00 (continuous service) has no
 * period: it is shown as plain hours.
 */
export function hoursParts(windows: ServiceWindow[]): HoursPart[] {
  const parts: HoursPart[] = [];
  for (const w of [...windows].sort((a, b) => toMinutes(a.open) - toMinutes(b.open))) {
    const open = toMinutes(w.open);
    const period = open < EVENING_FROM_MIN && closeMinutes(w) > EVENING_FROM_MIN ? null : periodOf(open);
    const last = parts[parts.length - 1];
    if (last && period !== null && last.period === period) last.windows.push(w);
    else parts.push({ period, windows: [w] });
  }
  return parts;
}

/** Is this time bookable for this date (part of the generated slots)? */
export function isBookableTime(date: string, min: number, hours: WeekHours, settings: Settings): boolean {
  return slotsForDate(date, hours, settings).some((s) => s.min === min);
}

/** Booking window: not before now + minLeadMin, not after today + maxAdvanceDays. */
export function isWithinBookingWindow(
  date: string,
  min: number,
  now: { date: string; minutes: number },
  settings: Settings,
): boolean {
  if (date > addDays(now.date, settings.maxAdvanceDays)) return false;
  const dayDiff = Math.round(
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${now.date}T00:00:00Z`)) / 86_400_000,
  );
  return dayDiff * 1440 + min >= now.minutes + settings.minLeadMin;
}

/** First day from today that still has a bookable time (opening hours and booking window, capacity aside). */
export function firstBookableDate(
  hours: WeekHours,
  settings: Settings,
  now: { date: string; minutes: number },
  lookaheadDays = 14,
): string {
  for (let i = 0; i <= lookaheadDays; i++) {
    const date = addDays(now.date, i);
    if (
      slotsForDate(date, hours, settings).some((slot) => isWithinBookingWindow(date, slot.min, now, settings))
    ) {
      return date;
    }
  }
  return now.date;
}
