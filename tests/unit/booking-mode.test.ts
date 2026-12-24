import { restaurantNewBookingEmail } from "@/modules/reservations/emails";
import { DEFAULT_SETTINGS, parseSettings } from "@/modules/reservations/settings";

describe("automatic confirmation setting", () => {
  it("is on by default, also for restaurants saved before it existed", () => {
    expect(DEFAULT_SETTINGS.autoConfirm).toBe(true);
    expect(parseSettings(JSON.stringify({ durationMin: 90, slotStepMin: 30 })).autoConfirm).toBe(true);
    expect(parseSettings(null).autoConfirm).toBe(true);
  });

  it("can be turned off", () => {
    expect(parseSettings(JSON.stringify({ autoConfirm: false })).autoConfirm).toBe(false);
  });
});

describe("restaurant notification", () => {
  const booking = {
    restaurantName: "Maison L",
    firstName: "Camille",
    lastName: "Martin",
    phone: "+33611223344",
    email: "camille@example.com",
    date: "2026-12-15",
    startMin: 20 * 60,
    partySize: 2,
    note: null,
    lang: "fr" as const,
  };

  it("announces a confirmed booking", () => {
    const mail = restaurantNewBookingEmail(booking, "https://resa.example/app/maison-l/reservations/1", true);
    expect(mail.subject).toContain("nouvelle réservation");
    expect(mail.text).toContain("confirmée automatiquement");
    expect(mail.text).toContain("Voir la réservation");
    expect(mail.text).not.toContain("Accepter ou refuser");
  });

  it("asks for an answer when confirmation is manual", () => {
    const mail = restaurantNewBookingEmail(
      booking,
      "https://resa.example/app/maison-l/reservations/1",
      false,
    );
    expect(mail.subject).toContain("nouvelle demande");
    expect(mail.text).toContain("Accepter ou refuser");
  });
});
