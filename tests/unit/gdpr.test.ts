import { monthlyCleanup } from "@/modules/reservations/gdpr";
import { upsertCustomer } from "@/modules/reservations/repo";
import { createTestDb, insertRestaurant } from "./d1-shim";

describe("monthlyCleanup", () => {
  it("anonymises customers whose last booking is more than 3 years old, keeps the others", async () => {
    const db = createTestDb();
    const r = await insertRestaurant(db, "maison-l");
    const old = await upsertCustomer(db, r, {
      firstName: "Old",
      lastName: "Guest",
      phone: "+33600000001",
      email: "o@x.fr",
    });
    const recent = await upsertCustomer(db, r, {
      firstName: "New",
      lastName: "Guest",
      phone: "+33600000002",
      email: "n@x.fr",
    });
    const insert = (customer: number, date: string) =>
      db
        .prepare(
          `INSERT INTO reservations (restaurant_id, customer_id, date, start_min, duration_min, party_size, note, status, source)
           VALUES (?, ?, ?, 1200, 90, 2, 'allergie', 'confirmed', 'web')`,
        )
        .bind(r, customer, date)
        .run();
    await insert(old, "2023-01-10");
    await insert(recent, "2023-01-10");
    await insert(recent, "2026-11-01");

    const { anonymized } = await monthlyCleanup(db, new Date("2026-12-01T03:00:00Z"));
    expect(anonymized).toBe(1);
    const rows = (await db.prepare("SELECT id, first_name, phone, email FROM customers ORDER BY id").all())
      .results;
    expect(rows).toEqual([
      { id: old, first_name: "Client", phone: `anon-${old}`, email: null },
      { id: recent, first_name: "New", phone: "+33600000002", email: "n@x.fr" },
    ]);
    const notes = (await db.prepare("SELECT customer_id, note FROM reservations ORDER BY id").all()).results;
    expect(notes).toEqual([
      { customer_id: old, note: null },
      { customer_id: recent, note: "allergie" },
      { customer_id: recent, note: "allergie" },
    ]);
  });
});
