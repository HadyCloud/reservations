import { createServer, type Server } from "node:http";
import { type Browser, expect, type FrameLocator, type Page, test } from "@playwright/test";

/**
 * The whole story on a fresh database (see scripts/e2e-server.ts): admin set-up, a restaurant and its
 * restaurateur, a booking from the restaurant's own website (iframe), acceptance, refusal, capacity, isolation.
 */

const SITE = "http://localhost:4000"; // fake restaurant website, allowed for Maison L by the e2e seed
const ADMIN = { email: "admin@example.com", password: "motdepasse-admin-1" };

/** Next given weekday at least `ahead` days from now (Maison L: Tuesday = lunch and dinner). */
function nextWeekday(weekday: number, ahead: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ahead);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const TUESDAY = nextWeekday(2, 2);
const WEDNESDAY = nextWeekday(3, 3);

const alertIn = (page: Page) => page.locator("form [role=alert]");

/** Waits for the confirmation, or fails with the message the form shows. */
async function expectSent(form: FrameLocator) {
  const sent = form.getByText(/Réservation confirmée|Demande envoyée/);
  const error = form.locator("form [role=alert]");
  await expect(sent.or(error).first()).toBeVisible({ timeout: 15_000 });
  if (await error.isVisible()) throw new Error(`Booking form error: ${await error.innerText()}`);
}

/**
 * The restaurant's website, served for real on localhost:4000: Chrome blocks a page that has no real
 * address (an intercepted request) from loading the platform on a loopback address.
 */
let site: Server;
test.beforeAll(async ({ baseURL }) => {
  site = createServer((_, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width"><title>Maison L</title></head>
<body style="margin:0;background:#f4eee1"><h1>Maison L</h1>
<section id="reserver"><div data-resa="maison-l" data-lang="fr" data-accent="#2e431a" data-bg="#f4eee1"></div></section>
<script src="${baseURL}/embed.js" async></script></body></html>`);
  });
  await new Promise<void>((resolve) => site.listen(4000, "127.0.0.1", resolve));
});
test.afterAll(() => new Promise<void>((resolve) => site.close(() => resolve())));

async function restaurantSite(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto(SITE);
  return page;
}

test("admin → restaurant → booking from the website → restaurateur", async ({ browser }) => {
  const admin = await (await browser.newContext()).newPage();
  let invite = "";

  await test.step("admin account via /setup (one-time code)", async () => {
    await admin.goto("/setup");
    await admin.fill('input[name="token"]', "wrong");
    await admin.fill('input[name="email"]', ADMIN.email);
    for (const field of await admin.locator('input[type="password"]').all()) await field.fill(ADMIN.password);
    await admin.getByRole("button").last().click();
    await expect(alertIn(admin)).toHaveText("Code d'installation incorrect.");
    await admin.fill('input[name="token"]', "e2e-setup");
    await admin.getByRole("button").last().click();
    await admin.waitForURL("**/admin");
    await expect(admin.getByRole("link", { name: "Maison L" }).first()).toBeVisible();
  });

  await test.step("Maison L sheet: embed code and the restaurateur's account", async () => {
    await admin.goto("/admin/maison-l");
    await expect(admin.locator("pre").first()).toContainText('data-resa="maison-l"');
    const addForm = admin.locator('form:has(h3:text("Ajouter un compte"))');
    await addForm.locator('input[name="email"]').fill("resto@example.com");
    await addForm.locator('input[name="name"]').fill("Jalal");
    await addForm.locator('button[type="submit"]').click();
    invite = await addForm.locator('input[aria-label="Lien"]').inputValue();
    expect(invite).toContain("/invite/");
    await admin.getByRole("button", { name: "Envoyer un email de test" }).click();
    await expect(
      admin.locator('form:has(button:has-text("Envoyer un email de test")) [role=alert]'),
    ).toContainText("Brevo");
  });

  await test.step("new restaurant, then a duplicate is refused", async () => {
    for (const attempt of [1, 2]) {
      await admin.goto("/admin/new");
      await admin.fill('input[name="name"]', "Le Petit Test");
      await admin.fill('input[name="website"]', "https://www.petit-test.fr/accueil");
      await admin.fill('input[name="capacity"]', "30");
      await admin.fill('input[name="reservation_email"]', "contact@petit-test.fr");
      await admin.fill('input[name="owner_email"]', "owner2@example.com");
      await admin.getByRole("button", { name: "Créer le restaurant" }).click();
      if (attempt === 1) await admin.waitForURL(/\/admin\/le-petit-test\?created=1&invite=manual/);
      else await expect(alertIn(admin)).toContainText("déjà pris");
    }
    const csp = (await admin.request.get("/r/le-petit-test")).headers()["content-security-policy"];
    expect(csp).toBe("frame-ancestors 'self' https://www.petit-test.fr https://petit-test.fr");
  });

  const page = await restaurantSite(browser);
  const form = page.frameLocator("#reserver iframe");

  await test.step("a customer books from the restaurant's website", async () => {
    await form.locator('input[type="date"]').fill(TUESDAY);
    await form.getByLabel("Heure").selectOption("20:00");
    await form.locator('input[name="firstName"]').fill("Camille");
    await form.locator('input[name="lastName"]').fill("Martin");
    await form.locator('input[name="phone"]').fill("06 11 22 33 44");
    await form.locator('input[name="email"]').fill("camille@example.com");
    await form.locator('textarea[name="note"]').fill("Anniversaire");
    const before = await page
      .locator("#reserver iframe")
      .evaluate((el) => Number.parseInt(el.style.height, 10));
    await form.locator('button[type="submit"]').click();
    await expectSent(form);
    await expect(form.getByText("Réservation confirmée !")).toBeVisible();
    // The iframe follows its content: the confirmation is much shorter than the form.
    await expect
      .poll(() => page.locator("#reserver iframe").evaluate((el) => Number.parseInt(el.style.height, 10)))
      .toBeLessThan(before);
  });

  const resto = await (
    await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
  ).newPage();

  await test.step("the restaurateur activates the account: the online booking is already confirmed", async () => {
    await resto.goto(invite);
    for (const field of await resto.locator('input[type="password"]').all())
      await field.fill("motdepasse-resto-1");
    await resto.getByRole("button", { name: /Enregistrer/ }).click();
    await resto.waitForURL("**/app/maison-l");
    await expect(resto.getByRole("link", { name: /en attente/ })).toHaveCount(0);
    await resto.goto(`/app/maison-l?date=${TUESDAY}`);
    await resto.getByText("Camille Martin").first().click();
    await expect(resto.getByText("Confirmée").first()).toBeVisible();
    await expect(resto.getByText("Réservée en ligne (confirmée automatiquement)")).toBeVisible();
    const sms = decodeURIComponent(
      (await resto.locator('a[href^="sms:"]').first().getAttribute("href")) ?? "",
    );
    expect(sms).toContain("sms:+33611223344");
    expect(sms).toContain("20h");
    await resto.goto(`/app/maison-l?date=${TUESDAY}`);
    await expect(resto.getByText("2 couverts réservés")).toBeVisible();
  });

  await test.step("phone booking beyond capacity needs « Forcer »", async () => {
    await resto.goto("/app/maison-l/new");
    await resto.fill('input[name="date"]', TUESDAY);
    await resto.fill('input[name="time"]', "20:00");
    await resto.fill('input[name="partySize"]', "79");
    await resto.fill('input[name="firstName"]', "Groupe");
    await resto.fill('input[name="lastName"]', "Entreprise");
    await resto.fill('input[name="phone"]', "0699887766");
    await resto
      .getByRole("button", { name: /Ajouter|Enregistrer/ })
      .last()
      .click();
    await expect(alertIn(resto)).toContainText("Capacité dépassée");
  });

  await test.step("with automatic confirmation off, a request is declined with a message", async () => {
    await resto.goto("/app/maison-l/settings");
    await resto.getByLabel("Confirmer automatiquement").uncheck();
    await resto.getByRole("button", { name: "Enregistrer les réglages" }).click();
    await expect(resto.getByText("Réglages enregistrés.")).toBeVisible();

    await form.getByText("Faire une autre réservation").click();
    await form.locator('input[type="date"]').fill(WEDNESDAY);
    await form.getByLabel("Heure").selectOption("13:00");
    await form.locator('input[name="firstName"]').fill("Léa");
    await form.locator('input[name="lastName"]').fill("Durand");
    await form.locator('input[name="phone"]').fill("+33 7 55 44 33 22");
    await form.locator('input[name="email"]').fill("lea@example.com");
    await form.locator('button[type="submit"]').click();
    await expectSent(form);
    await expect(form.getByText("Demande envoyée !")).toBeVisible();
    await resto.goto("/app/maison-l?f=pending&date=all");
    const row = resto.locator("li", { hasText: "Léa Durand" });
    await row.getByRole("button", { name: "Refuser" }).click();
    await row.locator('textarea[name="reason"]').fill("Complet ce midi-là");
    await row.getByRole("button", { name: "Confirmer le refus" }).click();
    await expect(row).toHaveCount(0);
    await resto.goto("/app/maison-l?f=cancelled&date=all");
    await expect(resto.locator("li", { hasText: "Léa Durand" }).getByText("Refusée")).toBeVisible();
  });

  await test.step("a restaurateur only sees their own restaurant", async () => {
    expect((await resto.goto("/app/le-petit-test"))?.status()).toBe(404);
    expect((await resto.goto("/admin"))?.status()).toBe(404);
  });
});
