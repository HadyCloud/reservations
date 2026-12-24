import {
  addMember,
  getClientBySlug,
  getMember,
  listMembers,
  memberRole,
  removeMember,
  userClients,
} from "@/core/clients";
import { getRestaurantByClient } from "@/modules/reservations/repo";
import { createTestDb, insertRestaurant, migrationsSql } from "./d1-shim";

describe("migration to clients", () => {
  it("turns every restaurant into a client with the same accounts, and keeps the former table", async () => {
    const db = createTestDb("0004");
    const maison = await insertRestaurant(db, "maison-l");
    // A gap in the ids, as after a deletion.
    await db
      .prepare("DELETE FROM restaurants WHERE id = ?")
      .bind(await insertRestaurant(db, "gone"))
      .run();
    await db
      .prepare(
        "INSERT INTO restaurants (id, slug, name, website, capacity, hours, reservation_email) VALUES (7, 'petit', 'Le Petit', 'https://p.fr', 30, '{}', 'p@p.fr')",
      )
      .run();
    await db.exec(`
      INSERT INTO users (id, email) VALUES (1, 'admin@x.fr'), (2, 'owner@x.fr'), (3, 'staff@x.fr'), (4, 'both@x.fr'), (5, 'nobody@x.fr');
      INSERT INTO memberships (user_id, restaurant_id, role) VALUES (2, ${maison}, 'owner'), (3, ${maison}, 'staff'), (4, ${maison}, 'staff'), (4, 7, 'owner');
    `);
    const before = await db
      .prepare(
        `SELECT u.email, r.slug, m.role FROM memberships m JOIN users u ON u.id = m.user_id
         JOIN restaurants r ON r.id = m.restaurant_id ORDER BY 1, 2`,
      )
      .all();

    await db.exec(migrationsSql("0004", "0005"));

    const after = await db
      .prepare(
        `SELECT u.email, c.slug, m.role FROM client_members m JOIN users u ON u.id = m.user_id
         JOIN clients c ON c.id = m.client_id ORDER BY 1, 2`,
      )
      .all();
    expect(after.results).toHaveLength(4);
    expect(after.results).toEqual(before.results);
    expect((await userClients(db, 4)).map((c) => c.name)).toEqual(["Le Petit", "maison-l"]);
    for (const slug of ["maison-l", "petit"]) {
      const client = await getClientBySlug(db, slug);
      expect((await getRestaurantByClient(db, client?.id ?? 0))?.slug).toBe(slug);
    }
    // The previous version of the app can still be put back.
    expect(await db.prepare("SELECT COUNT(*) AS n FROM memberships").first()).toEqual({ n: 4 });
  });
});

describe("accounts of a client", () => {
  const setup = async () => {
    const db = createTestDb();
    await db.exec(
      "INSERT INTO clients (id, slug, name) VALUES (1, 'maison-l', 'Maison L'), (2, 'zaatar', 'Zaatar')",
    );
    return db;
  };

  it("gives access to one client only", async () => {
    const db = await setup();
    const { userId, activated } = await addMember(db, 1, { email: "o@x.fr", name: "Jalal", role: "owner" });
    expect(activated).toBe(false);
    expect(await memberRole(db, 1, userId)).toBe("owner");
    expect(await memberRole(db, 2, userId)).toBeNull();
    expect(await getMember(db, 2, userId)).toBeNull();
    expect(await userClients(db, userId)).toEqual([{ id: 1, slug: "maison-l", name: "Maison L" }]);
  });

  it("keeps one account per email, whatever its case, and updates the role", async () => {
    const db = await setup();
    const first = await addMember(db, 1, { email: "o@x.fr", name: "", role: "staff" });
    await db.prepare("UPDATE users SET password_hash = 'x' WHERE id = ?").bind(first.userId).run();
    const again = await addMember(db, 1, { email: "O@x.fr", name: "Jalal", role: "owner" });
    expect(again).toEqual({ userId: first.userId, activated: true });
    expect(await listMembers(db, 1)).toMatchObject([
      { email: "o@x.fr", name: "Jalal", role: "owner", activated: 1, last_login: null },
    ]);
  });

  it("signs out someone left with no client, but not a platform admin", async () => {
    const db = await setup();
    const { userId } = await addMember(db, 1, { email: "o@x.fr", name: "", role: "owner" });
    await addMember(db, 2, { email: "o@x.fr", name: "", role: "owner" });
    const admin = await addMember(db, 1, { email: "admin@x.fr", name: "", role: "owner" });
    await db.prepare("UPDATE users SET is_platform_admin = 1 WHERE id = ?").bind(admin.userId).run();
    await db.exec(
      `INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES ('s1', ${userId}, 9, 1), ('s2', ${admin.userId}, 9, 1)`,
    );
    const sessions = async () => (await db.prepare("SELECT id FROM sessions ORDER BY id").all()).results;

    await removeMember(db, 1, userId);
    expect(await sessions()).toEqual([{ id: "s1" }, { id: "s2" }]);
    await removeMember(db, 2, userId);
    await removeMember(db, 1, admin.userId);
    expect(await sessions()).toEqual([{ id: "s2" }]);
  });
});
