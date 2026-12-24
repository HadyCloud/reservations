import { originOf, slugify } from "@/core/validation";
import { splitName } from "@/modules/reservations/names";
import { emailKey, formatPhone, isEmailKey, normalizePhone, realPhone } from "@/modules/reservations/phone";
import { displayStatus } from "@/modules/reservations/status";
import { bookingRequestSchema, staffBookingSchema } from "@/modules/reservations/validation";

describe("phone", () => {
  it("normalises French and international numbers", () => {
    expect(normalizePhone("06 12 34 56 78")).toBe("+33612345678");
    expect(normalizePhone("06.12.34.56.78")).toBe("+33612345678");
    expect(normalizePhone("+33 6 12 34 56 78")).toBe("+33612345678");
    expect(normalizePhone("0033612345678")).toBe("+33612345678");
    expect(normalizePhone("+961 3 123 456")).toBe("+9613123456");
    expect(normalizePhone("12")).toBeNull();
    expect(normalizePhone("hello")).toBeNull();
    expect(formatPhone("+33612345678")).toBe("06 12 34 56 78");
  });
});

describe("customers without a phone number", () => {
  it("keys them by email and name, and never mistakes the key for a number", () => {
    const key = emailKey("Camille@Example.com", "Camille", "Martin");
    expect(key).toBe("email:camille@example.com|camille martin");
    expect(isEmailKey(key)).toBe(true);
    expect(realPhone(key)).toBeNull();
    expect(realPhone("anon-12")).toBeNull();
    expect(realPhone(null)).toBeNull();
    expect(realPhone("+33612345678")).toBe("+33612345678");
  });
});

describe("bookingRequestSchema", () => {
  const valid = {
    name: "Layla Haddad",
    phone: "06 12 34 56 78",
    email: "Layla@Example.com",
    date: "2026-12-12",
    time: "20:00",
    partySize: "4",
    note: "Anniversaire",
    lang: "fr",
  };
  it("accepts a complete request and normalises it", () => {
    const r = bookingRequestSchema.parse(valid);
    expect(r).toMatchObject({
      firstName: "Layla",
      lastName: "Haddad",
      phone: "+33612345678",
      email: "layla@example.com",
      partySize: 4,
    });
  });
  it("splits the single name field into first and last name", () => {
    expect(splitName("Layla Haddad")).toEqual({ firstName: "Layla", lastName: "Haddad" });
    expect(splitName("  Jean   Pierre  de la Tour ")).toEqual({
      firstName: "Jean",
      lastName: "Pierre de la Tour",
    });
    expect(splitName("Layla")).toEqual({ firstName: "Layla", lastName: "" });
    expect(bookingRequestSchema.parse({ ...valid, name: "Layla" })).toMatchObject({
      firstName: "Layla",
      lastName: "",
    });
  });
  it("makes the phone number optional, but not a wrong one", () => {
    expect(bookingRequestSchema.parse({ ...valid, phone: "" }).phone).toBeNull();
    const { phone: _omitted, ...withoutPhone } = valid;
    expect(bookingRequestSchema.parse(withoutPhone).phone).toBeNull();
    expect(bookingRequestSchema.parse({ ...valid, phone: "   " }).phone).toBeNull();
    expect(bookingRequestSchema.safeParse({ ...valid, phone: "12" }).success).toBe(false);
  });
  it("requires a name and an email", () => {
    expect(bookingRequestSchema.safeParse({ ...valid, name: "" }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ ...valid, name: "L" }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ ...valid, email: "" }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ ...valid, email: "not-an-email" }).success).toBe(false);
  });
  it("rejects bad input and filled honeypots", () => {
    expect(bookingRequestSchema.safeParse({ ...valid, phone: "123" }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ ...valid, date: "2026-02-30" }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ ...valid, time: "25:00" }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ ...valid, note: "x".repeat(501) }).success).toBe(false);
    expect(bookingRequestSchema.safeParse({ ...valid, company: "spam" }).success).toBe(false);
  });
});

describe("staffBookingSchema", () => {
  const staff = { firstName: "Léa", date: "2026-12-12", time: "20:00", partySize: "2" };
  it("needs a phone number or an email, either one is enough", () => {
    expect(staffBookingSchema.safeParse(staff).success).toBe(false);
    expect(staffBookingSchema.parse({ ...staff, phone: "06 12 34 56 78" }).phone).toBe("+33612345678");
    expect(staffBookingSchema.parse({ ...staff, email: "lea@example.com" }).email).toBe("lea@example.com");
  });
  it("accepts a booking whose customer has no last name", () => {
    expect(staffBookingSchema.parse({ ...staff, email: "lea@example.com" }).lastName).toBe("");
  });
});

describe("helpers", () => {
  it("originOf and slugify", () => {
    expect(originOf("https://www.maison-l.fr/menu?x=1")).toBe("https://www.maison-l.fr");
    expect(originOf("javascript:alert(1)")).toBeNull();
    expect(slugify("Maison L")).toBe("maison-l");
    expect(slugify("Za'atar Café")).toBe("zaatar-cafe");
  });

  it("a confirmed booking becomes 'completed' once its end time has passed", () => {
    const r = { status: "confirmed" as const, date: "2026-12-08", start_min: 1140, duration_min: 90 };
    expect(displayStatus(r, { date: "2026-12-08", minutes: 1229 })).toBe("confirmed");
    expect(displayStatus(r, { date: "2026-12-08", minutes: 1230 })).toBe("completed");
    expect(displayStatus({ ...r, status: "pending" }, { date: "2026-12-09", minutes: 0 })).toBe("pending");
  });
});

describe("matchesFilter mirrors the SQL filters", () => {
  it("classifies a day's bookings", async () => {
    const { matchesFilter } = await import("@/modules/reservations/status");
    const now = { date: "2026-12-08", minutes: 900 };
    const lunchPending = { status: "pending" as const, date: "2026-12-08", start_min: 720, duration_min: 90 };
    const dinner = { status: "confirmed" as const, date: "2026-12-08", start_min: 1140, duration_min: 90 };
    expect(matchesFilter(lunchPending, "pending", now)).toBe(true);
    expect(matchesFilter(lunchPending, "upcoming", now)).toBe(false);
    expect(matchesFilter(dinner, "upcoming", now)).toBe(true);
    expect(matchesFilter(dinner, "completed", { date: "2026-12-08", minutes: 1260 })).toBe(true);
    expect(matchesFilter({ ...dinner, status: "declined" }, "cancelled", now)).toBe(true);
  });
});
