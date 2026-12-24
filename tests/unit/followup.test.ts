import type { D1Database } from "@cloudflare/workers-types";
import type { EmailContent } from "@/modules/reservations/email";
import { thankYouEmail } from "@/modules/reservations/emails";
import { sendThankYous, unsubscribeToken, verifyUnsubscribeToken } from "@/modules/reservations/followup";
import { createTestDb, insertRestaurant } from "./d1-shim";

const SECRET = "test-session-secret";
// 10:00 UTC on Wednesday 9 December 2026 = 11:00 in Paris: "yesterday" is the 8th.
const NOW = new Date("2026-12-09T10:00:00Z");
const REVIEW = "https://search.google.com/local/writereview?placeid=TEST";

type Sent = { to: string; content: EmailContent };

function fakeSender(sent: Sent[], fail = false) {
  return async (_r: unknown, to: { email: string }, content: EmailContent) => {
    sent.push({ to: to.email, content });
    return fail ? { ok: false as const, error: "Brevo down" } : { ok: true as const };
  };
}

async function setUp(db: D1Database, settings: Record<string, unknown> = {}) {
  const id = await insertRestaurant(db, "maison-l");
  await db
    .prepare(
      `UPDATE restaurants SET name = 'Maison L', settings = ?, email_from = 'reservations@maison-l.test',
         brevo_key_enc = 'encrypted' WHERE id = ?`,
    )
    .bind(JSON.stringify({ thankYou: true, reviewUrl: REVIEW, ...settings }), id)
    .run();
  return id;
}

let phone = 0;
async function booking(
  db: D1Database,
  restaurantId: number,
  o: { date: string; status?: string; email?: string; optOut?: boolean; lang?: string; customerId?: number },
): Promise<{ id: number; customerId: number }> {
  let customerId = o.customerId;
  if (!customerId) {
    phone++;
    const c = await db
      .prepare(
        `INSERT INTO customers (restaurant_id, first_name, last_name, phone, email, email_opt_out)
         VALUES (?, 'Camille', 'Martin', ?, ?, ?) RETURNING id`,
      )
      .bind(
        restaurantId,
        `+3360000${String(phone).padStart(4, "0")}`,
        o.email ?? "camille@example.com",
        o.optOut ? 1 : 0,
      )
      .first<{ id: number }>();
    customerId = c?.id ?? 0;
  }
  const r = await db
    .prepare(
      `INSERT INTO reservations (restaurant_id, customer_id, date, start_min, duration_min, party_size, lang, status, source)
       VALUES (?, ?, ?, 1200, 90, 2, ?, ?, 'web') RETURNING id`,
    )
    .bind(restaurantId, customerId, o.date, o.lang ?? "fr", o.status ?? "confirmed")
    .first<{ id: number }>();
  return { id: r?.id ?? 0, customerId };
}

const deps = (db: D1Database, sent: Sent[], fail = false) => ({
  db,
  encryptionKey: "unused",
  sessionSecret: SECRET,
  publicUrl: "https://resa.example",
  now: NOW,
  send: fakeSender(sent, fail),
});

const thanked = async (db: D1Database, id: number) =>
  (
    await db
      .prepare("SELECT thanked_at FROM reservations WHERE id = ?")
      .bind(id)
      .first<{ thanked_at: string | null }>()
  )?.thanked_at ?? null;

describe("day-after thank-you emails", () => {
  let db: D1Database;
  beforeEach(() => {
    db = createTestDb();
  });

  it("thanks yesterday's confirmed visits only, once", async () => {
    const r = await setUp(db);
    const yesterday = await booking(db, r, { date: "2026-12-08", lang: "en" });
    const dayBefore = await booking(db, r, { date: "2026-12-07" }); // missed run: still in the window
    const noShow = await booking(db, r, { date: "2026-12-08", status: "no_show" });
    const cancelled = await booking(db, r, { date: "2026-12-08", status: "cancelled" });
    const noEmail = await booking(db, r, { date: "2026-12-08", email: "" });
    const optedOut = await booking(db, r, { date: "2026-12-08", optOut: true });
    const tooOld = await booking(db, r, { date: "2026-12-06" });
    const today = await booking(db, r, { date: "2026-12-09" });

    const sent: Sent[] = [];
    expect(await sendThankYous(deps(db, sent))).toEqual({ sent: 2, failed: 0 });
    expect(await thanked(db, yesterday.id)).not.toBeNull();
    expect(await thanked(db, dayBefore.id)).not.toBeNull();
    for (const b of [noShow, cancelled, noEmail, optedOut, tooOld, today])
      expect(await thanked(db, b.id)).toBeNull();

    const english = sent.find((m) => m.content.subject.startsWith("Thank you"));
    expect(english?.content.text).toContain(REVIEW);
    expect(english?.content.text).toContain(
      `https://resa.example/desinscription/${await unsubscribeToken(SECRET, yesterday.customerId)}?lang=en`,
    );

    const events = await db
      .prepare(
        "SELECT reservation_id FROM reservation_events WHERE action = 'thanked' ORDER BY reservation_id",
      )
      .all<{ reservation_id: number }>();
    expect(events.results.map((e) => e.reservation_id)).toEqual([yesterday.id, dayBefore.id]);

    // The next run finds nothing left to send.
    expect(await sendThankYous(deps(db, []))).toEqual({ sent: 0, failed: 0 });
  });

  it("sends one email to a customer who came twice", async () => {
    const r = await setUp(db);
    const lunch = await booking(db, r, { date: "2026-12-08" });
    const dinner = await booking(db, r, { date: "2026-12-08", customerId: lunch.customerId });
    const sent: Sent[] = [];
    expect((await sendThankYous(deps(db, sent))).sent).toBe(1);
    expect(await thanked(db, dinner.id)).not.toBeNull();
  });

  it("does nothing for a restaurant that did not turn it on, or cannot email", async () => {
    const off = await setUp(db, { thankYou: false });
    await booking(db, off, { date: "2026-12-08" });
    expect((await sendThankYous(deps(db, []))).sent).toBe(0);

    await db
      .prepare("UPDATE restaurants SET settings = ?, brevo_key_enc = NULL")
      .bind(JSON.stringify({ thankYou: true }))
      .run();
    expect((await sendThankYous(deps(db, []))).sent).toBe(0);
  });

  it("releases a booking whose email failed, so the next run retries it", async () => {
    const r = await setUp(db);
    const b = await booking(db, r, { date: "2026-12-08" });
    expect(await sendThankYous(deps(db, [], true))).toEqual({ sent: 0, failed: 1 });
    expect(await thanked(db, b.id)).toBeNull();
    expect((await sendThankYous(deps(db, []))).sent).toBe(1);
  });
});

describe("thank-you email", () => {
  const base = { restaurantName: "Maison L", firstName: "Camille", unsubscribeUrl: "https://resa.example/u" };

  it("invites to review on Google, with nothing in return, and can be unsubscribed", () => {
    const fr = thankYouEmail({ ...base, lang: "fr", reviewUrl: REVIEW });
    expect(fr.subject).toBe("Merci pour votre visite chez Maison L");
    expect(fr.html).toContain(REVIEW);
    expect(fr.html).toContain("Laisser un avis Google");
    expect(fr.html).toContain("Ne plus recevoir ces emails");
    expect(fr.text).not.toMatch(/offert|cadeau|gagn/i);
  });

  it("leaves the review button out when the restaurant has no link", () => {
    const mail = thankYouEmail({ ...base, lang: "ar", reviewUrl: null });
    expect(mail.html).not.toContain("Google");
    expect(mail.html).toContain('dir="rtl"');
  });
});

describe("unsubscribe link", () => {
  it("accepts our signature only", async () => {
    const token = await unsubscribeToken(SECRET, 42);
    expect(await verifyUnsubscribeToken(SECRET, token)).toBe(42);
    expect(await verifyUnsubscribeToken("another-secret", token)).toBeNull();
    expect(await verifyUnsubscribeToken(SECRET, token.replace(/^42\./, "43."))).toBeNull();
    expect(await verifyUnsubscribeToken(SECRET, "42.not-a-signature")).toBeNull();
  });
});
