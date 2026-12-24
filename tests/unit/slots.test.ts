import { DEFAULT_SETTINGS } from "@/modules/reservations/settings";
import {
  firstBookableDate,
  hoursParts,
  isBookableTime,
  isWithinBookingWindow,
  openingHoursLine,
  periodOf,
  slotsForDate,
} from "@/modules/reservations/slots";
import { MAISON_HOURS } from "./d1-shim";

const times = (date: string) => slotsForDate(date, MAISON_HOURS, DEFAULT_SETTINGS).map((s) => s.time);

// 2026-12-07 is a Monday, 2026-12-08 a Tuesday, 2026-12-13 a Sunday.
describe("slotsForDate (Maison L, 30 min steps, last booking 1h before closing)", () => {
  it("Monday: evening only, last booking 21:30 (closes 22:30)", () => {
    expect(times("2026-12-07")).toEqual(["19:00", "19:30", "20:00", "20:30", "21:00", "21:30"]);
  });

  it("Tuesday: lunch until 14:00, dinner until 22:00", () => {
    expect(times("2026-12-08")).toEqual([
      "12:00",
      "12:30",
      "13:00",
      "13:30",
      "14:00",
      "19:00",
      "19:30",
      "20:00",
      "20:30",
      "21:00",
      "21:30",
      "22:00",
    ]);
  });

  it("Sunday: dinner until 21:00 (closes 22:00)", () => {
    const t = times("2026-12-13");
    expect(t.at(4)).toBe("14:00");
    expect(t.at(-1)).toBe("21:00");
  });

  it("tags each slot with its service", () => {
    const slots = slotsForDate("2026-12-08", MAISON_HOURS, DEFAULT_SETTINGS);
    expect(slots.find((s) => s.time === "12:00")?.service).toBe(0);
    expect(slots.find((s) => s.time === "19:00")?.service).toBe(1);
  });

  it("closed days have no slots", () => {
    expect(slotsForDate("2026-12-08", { ...MAISON_HOURS, 2: [] }, DEFAULT_SETTINGS)).toEqual([]);
  });

  it("never offers times after midnight", () => {
    const late = { ...MAISON_HOURS, 2: [{ open: "22:00", close: "02:00" }] };
    expect(
      slotsForDate("2026-12-08", late, DEFAULT_SETTINGS)
        .map((s) => s.time)
        .at(-1),
    ).toBe("23:30");
  });

  it("isBookableTime rejects off-grid and closed times", () => {
    expect(isBookableTime("2026-12-08", 20 * 60, MAISON_HOURS, DEFAULT_SETTINGS)).toBe(true);
    expect(isBookableTime("2026-12-08", 20 * 60 + 10, MAISON_HOURS, DEFAULT_SETTINGS)).toBe(false);
    expect(isBookableTime("2026-12-07", 12 * 60, MAISON_HOURS, DEFAULT_SETTINGS)).toBe(false); // Monday lunch
    expect(isBookableTime("2026-12-08", 22 * 60 + 30, MAISON_HOURS, DEFAULT_SETTINGS)).toBe(false);
  });
});

describe("isWithinBookingWindow (2h lead, 60 days ahead)", () => {
  const now = { date: "2026-12-08", minutes: 18 * 60 }; // Tuesday 18:00
  it("needs 2 hours of notice", () => {
    expect(isWithinBookingWindow("2026-12-08", 19 * 60 + 30, now, DEFAULT_SETTINGS)).toBe(false);
    expect(isWithinBookingWindow("2026-12-08", 20 * 60, now, DEFAULT_SETTINGS)).toBe(true);
  });
  it("accepts tomorrow lunch, refuses the past and beyond 60 days", () => {
    expect(isWithinBookingWindow("2026-12-09", 12 * 60, now, DEFAULT_SETTINGS)).toBe(true);
    expect(isWithinBookingWindow("2026-12-07", 21 * 60, now, DEFAULT_SETTINGS)).toBe(false);
    expect(isWithinBookingWindow("2027-02-06", 12 * 60, now, DEFAULT_SETTINGS)).toBe(true);
    expect(isWithinBookingWindow("2027-02-07", 12 * 60, now, DEFAULT_SETTINGS)).toBe(false);
  });
});

describe("firstBookableDate", () => {
  it("is today while a time is still bookable", () => {
    // Tuesday 8 December, 10:00: 12:00 is still 2 hours ahead.
    expect(firstBookableDate(MAISON_HOURS, DEFAULT_SETTINGS, { date: "2026-12-08", minutes: 600 })).toBe(
      "2026-12-08",
    );
  });
  it("moves to the next open day late in the evening", () => {
    // Tuesday 21:00: last booking 22:00 is less than 2 hours ahead → Wednesday.
    expect(firstBookableDate(MAISON_HOURS, DEFAULT_SETTINGS, { date: "2026-12-08", minutes: 21 * 60 })).toBe(
      "2026-12-09",
    );
  });
  it("skips closed days", () => {
    const closedMonday = { ...MAISON_HOURS, 1: [] };
    // Sunday 22:00 → Monday closed → Tuesday.
    expect(firstBookableDate(closedMonday, DEFAULT_SETTINGS, { date: "2026-12-06", minutes: 22 * 60 })).toBe(
      "2026-12-08",
    );
  });
});

describe("what customers see: Midi and Soir only", () => {
  const w = (open: string, close: string) => ({ open, close });

  it("a time before 16:00 is lunch, from 16:00 on it is dinner", () => {
    expect(periodOf(12 * 60)).toBe("lunch");
    expect(periodOf(15 * 60 + 59)).toBe("lunch");
    expect(periodOf(16 * 60)).toBe("dinner");
    expect(periodOf(22 * 60)).toBe("dinner");
  });

  it("names lunch and dinner whatever the restaurant's services", () => {
    expect(hoursParts([w("12:00", "15:00"), w("19:00", "23:00")])).toEqual([
      { period: "lunch", open: "12:00", close: "15:00" },
      { period: "dinner", open: "19:00", close: "23:00" },
    ]);
  });

  it("shows one span per period, never the services' split", () => {
    // Two dinner services back to back read as one evening.
    expect(hoursParts([w("12:00", "15:00"), w("19:00", "21:00"), w("21:00", "23:00")])).toEqual([
      { period: "lunch", open: "12:00", close: "15:00" },
      { period: "dinner", open: "19:00", close: "23:00" },
    ]);
    // A break between two lunch services is not shown either: the time list only offers bookable times.
    expect(hoursParts([w("19:00", "23:00"), w("11:30", "13:00"), w("13:30", "15:00")])).toEqual([
      { period: "lunch", open: "11:30", close: "15:00" },
      { period: "dinner", open: "19:00", close: "23:00" },
    ]);
    // The span ends at the latest closing, after midnight included.
    expect(hoursParts([w("19:00", "23:00"), w("20:00", "22:00")])).toEqual([
      { period: "dinner", open: "19:00", close: "23:00" },
    ]);
    expect(hoursParts([w("19:00", "22:00"), w("22:00", "01:00")])).toEqual([
      { period: "dinner", open: "19:00", close: "01:00" },
    ]);
  });

  it("gives no period to a continuous service, and counts a closing after midnight as dinner", () => {
    expect(hoursParts([w("12:00", "23:00")])).toEqual([{ period: null, open: "12:00", close: "23:00" }]);
    expect(hoursParts([w("19:00", "01:00")])[0]?.period).toBe("dinner");
    expect(hoursParts([w("12:00", "16:00")])[0]?.period).toBe("lunch");
  });

  it("writes the hours line the customer reads", () => {
    const maisonL = [w("12:00", "15:00"), w("19:00", "21:00"), w("21:00", "23:00")];
    expect(openingHoursLine(maisonL, "fr", 60)).toBe(
      "Midi : 12h–15h · Soir : 19h–23h. Dernière réservation 1h avant la fermeture.",
    );
    expect(openingHoursLine(maisonL, "en", 60)).toBe(
      "Lunch : 12:00–15:00 · Dinner : 19:00–23:00. Last booking 1h before closing.",
    );
    expect(openingHoursLine([w("12:00", "23:00")], "fr", 30)).toBe(
      "12h–23h. Dernière réservation 30 min avant la fermeture.",
    );
  });
});
