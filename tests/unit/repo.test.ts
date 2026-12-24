import type { D1Database } from "@cloudflare/workers-types";
import { rateLimit } from "@/core/rate-limit";
import {
  getReservation,
  holdsForDay,
  insertReservationIfRoom,
  listReservations,
  summarizeDay,
  upsertCustomer,
} from "@/modules/reservations/repo";
import { createTestDb, insertRestaurant, MAISON_HOURS } from "./d1-shim";

const DAY = "2026-12-08"; // Tuesday

async function book(
  db: D1Database,
  restaurantId: number,
  time: string,
  party: number,
  phone = "+33600000001",
) {
  const customerId = await upsertCustomer(db, restaurantId, {
    firstName: "Test",
    lastName: "Client",
    phone,
    email: "",
  });
  const [hh = "0", mm = "0"] = time.split(":");
  return insertReservationIfRoom(
    db,
    {
      restaurantId,
      customerId,
      date: DAY,
      startMin: Number(hh) * 60 + Number(mm),
      durationMin: 90,
      partySize: party,
      note: "",
      lang: "fr",
      status: "pending",
      source: "web",
      special: null,
    },
    80,
  );
}

describe("insertReservationIfRoom (single atomic statement)", () => {
  let db: D1Database;
  let maison: number;
  beforeEach(async () => {
    db = createTestDb();
    maison = await insertRestaurant(db, "maison-l");
  });

  it("accepts bookings until 80 covers overlap, then refuses", async () => {
    expect(await book(db, maison, "19:00", 50)).toBeTypeOf("number");
    expect(await book(db, maison, "20:00", 30)).toBeTypeOf("number");
    expect(await book(db, maison, "19:30", 1)).toBeNull(); // 50 + 30 already overlap at 20:00
    expect(await book(db, maison, "20:30", 50)).toBeTypeOf("number"); // the 19:00 group has left
    expect(await book(db, maison, "21:00", 1)).toBeNull(); // 30 + 50 at 21:00
  });

  it("checks later arrivals inside the stay, not only the start time", async () => {
    expect(await book(db, maison, "20:00", 60)).toBeTypeOf("number");
    // 19:00 → 20:30 is empty at 19:00 but meets the 60 covers arriving at 20:00.
    expect(await book(db, maison, "19:00", 21)).toBeNull();
    expect(await book(db, maison, "19:00", 20)).toBeTypeOf("number");
  });

  it("declined and cancelled bookings free their seats", async () => {
    const id = await book(db, maison, "19:00", 80);
    expect(await book(db, maison, "19:00", 1)).toBeNull();
    await db.prepare("UPDATE reservations SET status = 'declined' WHERE id = ?").bind(id).run();
    expect(await book(db, maison, "19:00", 80)).toBeTypeOf("number");
  });

  it("each restaurant has its own capacity", async () => {
    const other = await insertRestaurant(db, "autre");
    expect(await book(db, maison, "19:00", 80)).toBeTypeOf("number");
    expect(await book(db, other, "19:00", 80)).toBeTypeOf("number");
  });
});

describe("restaurant isolation", () => {
  it("a restaurant never reads another restaurant's reservations or customers", async () => {
    const db = createTestDb();
    const maison = await insertRestaurant(db, "maison-l");
    const other = await insertRestaurant(db, "autre");
    const id = await book(db, other, "19:00", 4, "+33611111111");
    expect(id).not.toBeNull();
    expect(await getReservation(db, maison, id ?? 0)).toBeNull();
    const now = { date: "2026-12-01", minutes: 0 };
    expect(
      await listReservations(db, { restaurantId: maison, date: DAY, filter: "all", search: "", now }),
    ).toEqual([]);
    expect(
      await listReservations(db, { restaurantId: other, date: DAY, filter: "all", search: "", now }),
    ).toHaveLength(1);
    // Same phone number at two restaurants = two separate customer records.
    const a = await upsertCustomer(db, maison, {
      firstName: "A",
      lastName: "B",
      phone: "+33611111111",
      email: "",
    });
    const b = await upsertCustomer(db, other, {
      firstName: "A",
      lastName: "B",
      phone: "+33611111111",
      email: "",
    });
    expect(a).not.toBe(b);
  });
});

describe("listReservations filters and search", () => {
  it("splits pending, upcoming, completed and cancelled", async () => {
    const db = createTestDb();
    const r = await insertRestaurant(db, "maison-l");
    const pending = await book(db, r, "12:00", 2, "+33600000001");
    const confirmed = await book(db, r, "19:00", 2, "+33600000002");
    const cancelled = await book(db, r, "20:00", 2, "+33600000003");
    await db.prepare("UPDATE reservations SET status = 'confirmed' WHERE id = ?").bind(confirmed).run();
    await db.prepare("UPDATE reservations SET status = 'cancelled' WHERE id = ?").bind(cancelled).run();
    await db.prepare("UPDATE customers SET first_name = 'Layla' WHERE phone = '+33600000002'").run();

    const ids = async (
      filter: "all" | "pending" | "upcoming" | "completed" | "cancelled",
      minutes: number,
      search = "",
    ) =>
      (
        await listReservations(db, {
          restaurantId: r,
          date: DAY,
          filter,
          search,
          now: { date: DAY, minutes },
        })
      ).map((x) => x.id);
    // Tuesday 15:00: lunch is over, dinner is ahead.
    expect(await ids("all", 900)).toEqual([pending, confirmed, cancelled]);
    expect(await ids("pending", 900)).toEqual([pending]);
    expect(await ids("upcoming", 900)).toEqual([confirmed]); // the unanswered lunch request is past
    expect(await ids("cancelled", 900)).toEqual([cancelled]);
    expect(await ids("completed", 900)).toEqual([]);
    // 21:00: the 19:00 dinner (ends 20:30) is completed.
    expect(await ids("completed", 1260)).toEqual([confirmed]);
    expect(await ids("all", 900, "layla")).toEqual([confirmed]);
    expect(await ids("all", 900, "06 00 00 00 03")).toEqual([cancelled]);
  });
});

describe("summarizeDay", () => {
  it("reports the peak of simultaneous covers per service", async () => {
    const db = createTestDb();
    const r = await insertRestaurant(db, "maison-l");
    await book(db, r, "12:00", 10);
    await book(db, r, "12:30", 14);
    await book(db, r, "19:00", 30);
    await book(db, r, "21:00", 20);
    const [lunch, dinner] = summarizeDay(DAY, MAISON_HOURS, await holdsForDay(db, r, DAY));
    expect(lunch).toMatchObject({ label: "Midi", peak: 24, covers: 24 });
    expect(dinner).toMatchObject({ label: "Soir", peak: 30, covers: 50 });
  });
});

describe("rateLimit", () => {
  it("allows `limit` hits per window", async () => {
    const db = createTestDb();
    for (let i = 0; i < 3; i++) expect(await rateLimit(db, "ip:1", 3, 60_000)).toBe(true);
    expect(await rateLimit(db, "ip:1", 3, 60_000)).toBe(false);
    expect(await rateLimit(db, "ip:2", 3, 60_000)).toBe(true);
  });
});

describe("customers without a phone number", () => {
  const person = { firstName: "Camille", lastName: "Martin" };
  const stored = async (db: D1Database, id: number) =>
    db.prepare("SELECT phone, email, first_name FROM customers WHERE id = ?").bind(id).first<{
      phone: string;
      email: string | null;
      first_name: string;
    }>();

  it("keeps one record per email and name", async () => {
    const db = createTestDb();
    const r = await insertRestaurant(db, "maison-l");
    const first = await upsertCustomer(db, r, { ...person, phone: null, email: "Camille@Example.com" });
    const again = await upsertCustomer(db, r, { ...person, phone: null, email: "camille@example.com" });
    const sameNameOtherCase = await upsertCustomer(db, r, {
      firstName: "CAMILLE",
      lastName: "martin",
      phone: null,
      email: "camille@example.com",
    });
    expect(again).toBe(first);
    expect(sameNameOtherCase).toBe(first);
    // Someone else sharing the email address is not the same customer.
    const other = await upsertCustomer(db, r, {
      firstName: "Paul",
      lastName: "Martin",
      phone: null,
      email: "camille@example.com",
    });
    expect(other).not.toBe(first);
  });

  it("refuses a customer with neither a number nor an email", async () => {
    const db = createTestDb();
    const r = await insertRestaurant(db, "maison-l");
    await expect(upsertCustomer(db, r, { ...person, phone: null, email: "" })).rejects.toThrow();
  });

  it("gives the same person's earlier record the number they leave later", async () => {
    const db = createTestDb();
    const r = await insertRestaurant(db, "maison-l");
    const first = await upsertCustomer(db, r, { ...person, phone: null, email: "camille@example.com" });
    const later = await upsertCustomer(db, r, {
      ...person,
      phone: "+33611223344",
      email: "camille@example.com",
    });
    expect(later).toBe(first);
    expect((await stored(db, first))?.phone).toBe("+33611223344");
  });

  it("reuses the record of a customer known by number who books again without it", async () => {
    const db = createTestDb();
    const r = await insertRestaurant(db, "maison-l");
    const first = await upsertCustomer(db, r, {
      ...person,
      phone: "+33611223344",
      email: "camille@example.com",
    });
    const again = await upsertCustomer(db, r, { ...person, phone: null, email: "camille@example.com" });
    expect(again).toBe(first);
    expect((await stored(db, first))?.phone).toBe("+33611223344");
  });

  it("never exposes the stored key as a phone number", async () => {
    const db = createTestDb();
    const r = await insertRestaurant(db, "maison-l");
    const customerId = await upsertCustomer(db, r, { ...person, phone: null, email: "camille@example.com" });
    expect((await stored(db, customerId))?.phone.startsWith("email:")).toBe(true);
    const id = await insertReservationIfRoom(
      db,
      {
        restaurantId: r,
        customerId,
        date: DAY,
        startMin: 20 * 60,
        durationMin: 90,
        partySize: 2,
        note: "",
        lang: "fr",
        status: "confirmed",
        source: "web",
        special: null,
      },
      80,
    );
    expect((await getReservation(db, r, id ?? 0))?.phone).toBeNull();
    const now = { date: DAY, minutes: 600 };
    const list = await listReservations(db, { restaurantId: r, date: DAY, filter: "all", search: "", now });
    expect(list.map((x) => x.phone)).toEqual([null]);
    // Digits of the email address are not taken for a phone number.
    const digits = await listReservations(db, {
      restaurantId: r,
      date: DAY,
      filter: "all",
      search: "example",
      now,
    });
    expect(digits).toHaveLength(0);
  });
});
