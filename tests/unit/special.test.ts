import type { D1Database } from "@cloudflare/workers-types";
import { addDays, weekdayOf, zonedNow } from "@/core/time";
import { createWebBooking, offeredSlots } from "@/modules/reservations/booking";
import { getReservation, getRestaurantBySlug, type Restaurant } from "@/modules/reservations/repo";
import { DEFAULT_SETTINGS, parseSettings, specialSchema } from "@/modules/reservations/settings";
import {
  addSpecialDate,
  inSpecialHours,
  removeSpecialDate,
  specialDates,
  specialHoursText,
  specialLabelFor,
  specialSlots,
} from "@/modules/reservations/special";
import { bookingRequestSchema } from "@/modules/reservations/validation";
import { createTestDb, insertRestaurant } from "./d1-shim";

// booking.ts reads the database through env.ts: point it at the test database.
const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/core/env", () => ({
  db: () => state.db,
  env: () => ({}),
  encryptionKey: () => "",
  afterResponse: (work: Promise<unknown>) => {
    work.catch(() => {});
  },
}));

const WINGS = {
  enabled: true,
  label: "Open Wings",
  description: "Ailes à volonté",
  sittings: [{ open: "19:00", close: "23:00" }],
  startOnly: false,
};
const today = zonedNow(new Date(), "Europe/Paris").date;
const SPECIAL_DAY = addDays(today, 5);
const OTHER_DAY = addDays(today, 6);
const CLOSED_DAY = addDays(today, 7);

let db: D1Database;
let restaurant: Restaurant;

beforeEach(async () => {
  db = createTestDb();
  state.db = db;
  const id = await insertRestaurant(db, "wings");
  // Lunch and dinner every day, except CLOSED_DAY's weekday.
  const day = [
    { open: "12:00", close: "15:00" },
    { open: "19:00", close: "23:00" },
  ];
  const hours = Object.fromEntries(
    [0, 1, 2, 3, 4, 5, 6].map((d) => [d, d === weekdayOf(CLOSED_DAY) ? [] : day]),
  );
  await db
    .prepare("UPDATE restaurants SET hours = ?, settings = ? WHERE id = ?")
    .bind(JSON.stringify(hours), JSON.stringify({ ...DEFAULT_SETTINGS, special: WINGS }), id)
    .run();
  await addSpecialDate(db, id, SPECIAL_DAY);
  await addSpecialDate(db, id, CLOSED_DAY);
  const r = await getRestaurantBySlug(db, "wings");
  if (!r) throw new Error("restaurant missing");
  restaurant = r;
});

const times = (slots: { time: string }[]) => slots.map((s) => s.time);

function request(over: Record<string, unknown>) {
  return bookingRequestSchema.parse({
    name: "Camille Martin",
    email: `c${Math.random().toString(36).slice(2)}@example.com`,
    date: SPECIAL_DAY,
    time: "20:00",
    partySize: 4,
    lang: "fr",
    ...over,
  });
}

describe("special nights setting", () => {
  it("is off by default, also for restaurants saved before it existed", () => {
    expect(DEFAULT_SETTINGS.special.enabled).toBe(false);
    expect(parseSettings(JSON.stringify({ durationMin: 90 })).special.enabled).toBe(false);
  });

  it("needs a name when on, and two different hours", () => {
    expect(specialSchema.safeParse({ ...WINGS, label: "" }).success).toBe(false);
    expect(specialSchema.safeParse({ ...WINGS, enabled: false, label: "" }).success).toBe(true);
    expect(specialSchema.safeParse({ ...WINGS, sittings: [{ open: "19:00", close: "19:00" }] }).success).toBe(
      false,
    );
    expect(specialSchema.safeParse({ ...WINGS, sittings: [] }).success).toBe(false);
    expect(specialSchema.safeParse(WINGS).success).toBe(true);
  });
});

describe("special night services", () => {
  it("reads a setting saved with a single {open, close}", () => {
    const old = { enabled: true, label: "Open Wings", description: "", open: "19:00", close: "23:00" };
    expect(parseSettings(JSON.stringify({ special: old })).special.sittings).toEqual([
      { open: "19:00", close: "23:00" },
    ]);
  });

  it("can be booked only at the start of each service (Route 961: 19h and 21h)", () => {
    const special = {
      ...WINGS,
      sittings: [
        { open: "21:00", close: "22:30" },
        { open: "19:00", close: "20:30" },
      ],
      startOnly: true,
    };
    const settings = { ...restaurant.settings, special };
    expect(times(specialSlots(settings))).toEqual(["19:00", "21:00"]);
    expect(inSpecialHours(special, 20 * 60)).toBe(true);
    expect(inSpecialHours(special, 20 * 60 + 45)).toBe(false);
    expect(specialHoursText(special, "fr")).toBe("19h–20h30, 21h–22h30");
  });
});

describe("special night times", () => {
  it("follow the restaurant's step and last booking before the end", () => {
    expect(times(specialSlots(restaurant.settings))).toEqual([
      "19:00",
      "19:30",
      "20:00",
      "20:30",
      "21:00",
      "21:30",
      "22:00",
    ]);
    expect(inSpecialHours(WINGS, 19 * 60)).toBe(true);
    expect(inSpecialHours(WINGS, 22 * 60 + 59)).toBe(true);
    expect(inSpecialHours(WINGS, 23 * 60)).toBe(false);
    expect(inSpecialHours(WINGS, 12 * 60 + 30)).toBe(false);
  });

  it("keep the evening of a special date for the special night; lunch stays regular", async () => {
    const regular = await offeredSlots(restaurant, SPECIAL_DAY, false);
    expect(regular.specialDay).toBe(true);
    expect(times(regular.slots)).toEqual(["12:00", "12:30", "13:00", "13:30", "14:00"]);
    expect(times((await offeredSlots(restaurant, SPECIAL_DAY, true)).slots)).toContain("20:00");
  });

  it("are offered only on special dates, even on a day the restaurant is usually closed", async () => {
    expect((await offeredSlots(restaurant, OTHER_DAY, true)).slots).toEqual([]);
    expect(times((await offeredSlots(restaurant, OTHER_DAY, false)).slots)).toContain("20:00");
    expect((await offeredSlots(restaurant, CLOSED_DAY, false)).slots).toEqual([]);
    expect(times((await offeredSlots(restaurant, CLOSED_DAY, true)).slots)).toContain("20:00");
  });

  it("disappear when the button is turned off", async () => {
    const off = {
      ...restaurant,
      settings: { ...restaurant.settings, special: { ...WINGS, enabled: false } },
    };
    expect(times((await offeredSlots(off, SPECIAL_DAY, false)).slots)).toContain("20:00");
    expect((await offeredSlots(off, SPECIAL_DAY, true)).slots).toEqual([]);
  });
});

describe("special night bookings", () => {
  it("are taken with the button, and keep the night's name", async () => {
    const res = await createWebBooking(
      restaurant,
      request({ special: true }),
      "1.1.1.1",
      "https://x/app/wings",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect((await getReservation(db, restaurant.id, res.id))?.special).toBe("Open Wings");
  });

  it("are refused without the button during its hours, or with it on another day", async () => {
    expect(await createWebBooking(restaurant, request({}), "1.1.1.2", "")).toEqual({
      ok: false,
      error: "slot",
    });
    expect(
      await createWebBooking(restaurant, request({ special: true, date: OTHER_DAY }), "1.1.1.3", ""),
    ).toEqual({ ok: false, error: "slot" });
    const lunch = await createWebBooking(restaurant, request({ time: "12:30" }), "1.1.1.4", "");
    expect(lunch.ok).toBe(true);
    if (lunch.ok) expect((await getReservation(db, restaurant.id, lunch.id))?.special).toBeNull();
  });

  it("include phone bookings made during the night's hours", async () => {
    expect(await specialLabelFor(db, restaurant, SPECIAL_DAY, 20 * 60)).toBe("Open Wings");
    expect(await specialLabelFor(db, restaurant, SPECIAL_DAY, 12 * 60 + 30)).toBeNull();
    expect(await specialLabelFor(db, restaurant, OTHER_DAY, 20 * 60)).toBeNull();
  });

  it("keep their name when the date is removed", async () => {
    const res = await createWebBooking(restaurant, request({ special: true }), "1.1.1.5", "");
    await removeSpecialDate(db, restaurant.id, SPECIAL_DAY);
    expect(await specialDates(db, restaurant.id, today, addDays(today, 30))).toEqual([CLOSED_DAY]);
    if (res.ok) expect((await getReservation(db, restaurant.id, res.id))?.special).toBe("Open Wings");
  });
});
