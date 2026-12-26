import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { type Browser, expect, type FrameLocator, type Page, test } from "@playwright/test";

/**
 * The whole story on a fresh database (see scripts/e2e-server.ts): admin set-up, a restaurant and its
 * restaurateur, a booking from the restaurant's own website (iframe), acceptance, refusal, capacity, isolation,
 * the day-after thank-you email, and special nights ("Open Wings").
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
const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
/** Same value as SESSION_SECRET in scripts/e2e-server.ts (signs the unsubscribe links). */
const E2E_SESSION_SECRET = "e2e-only-session-secret-0123456789";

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
    // Customers see "Midi" and "Soir", never "Service 1, 2…".
    await expect(form.locator('optgroup[label="Midi"]')).toHaveCount(1);
    await expect(form.locator('optgroup[label="Soir"]')).toHaveCount(1);
    await expect(form.getByText(/Service \d/)).toHaveCount(0);
    // On a phone the form is short: no hours line, no phone field, no "required fields" note,
    // and the number of guests sits next to the time.
    await expect(form.getByText("Midi : 12h–15h · Soir : 19h–23h.", { exact: false })).toBeHidden();
    await expect(form.locator('input[name="phone"]')).toBeHidden();
    await expect(form.getByText("Champs obligatoires", { exact: false })).toBeHidden();
    const partyBox = await form.getByLabel("Nombre de personnes").boundingBox();
    const timeBox = await form.getByLabel("Heure").boundingBox();
    expect(Math.abs((partyBox?.y ?? 0) - (timeBox?.y ?? 1))).toBeLessThan(2);
    await form.getByLabel("Heure").selectOption("20:00");
    // Only the name and the email are mandatory (the phone number and the note are optional).
    await form.locator('button[type="submit"]').click();
    await expect(form.getByText("Champ obligatoire.", { exact: true })).toHaveCount(2);
    await expect(
      form.locator(`#${await form.locator('input[name="phone"]').getAttribute("id")}-err`),
    ).toHaveCount(0);
    await form.locator('input[name="name"]').fill("Camille Martin");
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
    // Putting the form on the website is the platform admin's job: no "Intégration" page for the restaurateur.
    const nav = resto.getByRole("navigation", { name: "Navigation du restaurant" });
    await expect(nav.getByRole("link", { name: "Réglages" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Intégration" })).toHaveCount(0);
    expect((await resto.request.get("/app/maison-l/integration")).status()).toBe(404);
    await expect(resto.getByRole("link", { name: /en attente/ })).toHaveCount(0);
    // On a phone, the calendar opens from the button next to the day (no "Aujourd'hui", nothing at the bottom).
    await expect(resto.getByText("Aujourd'hui", { exact: true })).toHaveCount(0);
    await resto.getByLabel("Calendrier").click();
    await resto.locator("details[open]").getByLabel("Mois suivant").click();
    await resto.waitForURL(/[?&]m=\d{4}-\d{2}/);
    const firstOfMonth = resto.locator("details[open] a[aria-label]").filter({ hasText: /^1$/ });
    await firstOfMonth.click();
    await resto.waitForURL(/[?&]date=\d{4}-\d{2}-01/);
    await expect(resto.locator("details[open]")).toHaveCount(0);
    await resto.goto(`/app/maison-l?date=${TUESDAY}`);
    await resto.getByText("Camille Martin").first().click();
    await expect(resto.getByText("Confirmée").first()).toBeVisible();
    await expect(resto.getByText("Réservée en ligne (confirmée automatiquement)")).toBeVisible();
    await resto.goto(`/app/maison-l?date=${TUESDAY}`);
    await expect(resto.getByText("2 couverts réservés")).toBeVisible();
  });

  await test.step("clicked before the scripts run, a form still works, with nothing typed in the address", async () => {
    const early = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
    const signIn = async (password: string) => {
      await early.goto("/login");
      await early.fill('input[name="email"]', ADMIN.email);
      await early.fill('input[name="password"]', password);
      await early.getByRole("button", { name: "Se connecter" }).click();
    };
    /** The customer search is the only form allowed to write what it holds in the address. */
    const expectNoLeak = async (path: string) => {
      expect((await early.goto(path))?.status()).toBe(200);
      expect(await early.locator("main form").count()).toBeGreaterThan(0);
      await expect(early.locator('form:not([method="post" i]):not(search form)')).toHaveCount(0);
    };
    await signIn("un-autre-mot-de-passe");
    await expect(alertIn(early)).toHaveText("Email ou mot de passe incorrect.");
    expect(new URL(early.url()).search).toBe("");
    for (const path of ["/login", "/forgot"]) await expectNoLeak(path);
    await signIn(ADMIN.password);
    await early.waitForURL("**/admin");
    const space = "/app/maison-l";
    for (const path of [
      "/admin/new",
      "/admin/maison-l",
      space,
      `${space}/new`,
      `${space}/settings`,
      "/r/maison-l",
    ])
      await expectNoLeak(path);
    // The booking form needs the scripts (they ask for the times): its button waits for them.
    await expect(early.locator('button[type="submit"]')).toBeDisabled();
    // So does a button that asks for a confirmation.
    await early.goto("/admin/maison-l");
    await expect(early.getByRole("button", { name: "Lien nouveau mot de passe" })).toBeEnabled();
    await expect(early.getByRole("button", { name: "Retirer" })).toBeDisabled();
    // An activation link asked for, then opened, just as early.
    await early.goto("/admin/le-petit-test");
    await early.getByRole("button", { name: "Lien d'activation" }).click();
    const link = await early.locator('input[aria-label="Lien"]').inputValue();
    expect(new URL(early.url()).search).toBe("");
    await expectNoLeak(link);
    for (const field of await early.locator('input[type="password"]').all())
      await field.fill("motdepasse-resto-2");
    await early.getByRole("button", { name: /Enregistrer/ }).click();
    await early.waitForURL("**/app/le-petit-test");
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
    // No phone number this time: the name and the email are enough.
    await form.locator('input[name="name"]').fill("Léa Durand");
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
    const declined = resto.locator("li", { hasText: "Léa Durand" });
    await expect(declined.getByText("Refusée")).toBeVisible();
    // Without a number, the list shows the email, and the booking has no call / SMS / WhatsApp button.
    await expect(declined).toContainText("lea@example.com");
    await declined.getByText("Léa Durand").click();
    await expect(resto.getByText("lea@example.com").first()).toBeVisible();
    await expect(resto.locator('a[href^="tel:"], a[href^="sms:"], a[href*="wa.me"]')).toHaveCount(0);
  });

  await test.step("a restaurateur only sees their own restaurant", async () => {
    expect((await resto.goto("/app/le-petit-test"))?.status()).toBe(404);
    expect((await resto.goto("/admin"))?.status()).toBe(404);
  });

  await test.step("the day after a visit, the customer is thanked automatically", async () => {
    // Set up by the platform admin only: emails, then "Après la visite".
    await admin.goto("/admin/maison-l");
    await admin.fill('input[name="email_from"]', "reservations@maison-l.test");
    await admin.fill('input[name="brevo_key"]', "xkeysib-e2e-dummy");
    await admin.check('input[name="thank_you"]');
    await admin.fill('input[name="review_url"]', "https://g.page/r/maison-l-e2e/review");
    await admin.getByRole("button", { name: "Enregistrer la fiche" }).click();
    await expect(admin.getByText("Restaurant enregistré.")).toBeVisible();
    await admin.getByRole("button", { name: "Envoyer un exemple du remerciement" }).click();
    await expect(admin.getByText(/Exemple du remerciement envoyé/)).toBeVisible();

    // The booking form now tells customers about it.
    await admin.goto("/r/maison-l");
    await expect(admin.getByText(/vous remercier après votre visite/)).toBeVisible();

    // A visit yesterday (phone booking with an email), then the daily job.
    await resto.goto("/app/maison-l/new");
    await resto.fill('input[name="date"]', YESTERDAY);
    await resto.fill('input[name="time"]', "20:00");
    await resto.fill('input[name="partySize"]', "2");
    await resto.fill('input[name="firstName"]', "Paul");
    await resto.fill('input[name="lastName"]', "Lefèvre");
    await resto.fill('input[name="phone"]', "0611112222");
    await resto.fill('input[name="email"]', "paul@example.com");
    await resto
      .getByRole("button", { name: /Ajouter|Enregistrer/ })
      .last()
      .click();
    await resto.waitForURL(/\/reservations\/\d+/);
    const bookingUrl = resto.url().split("?")[0] ?? "";
    expect((await resto.request.get("/cdn-cgi/local/scheduled?cron=0+10+*+*+*")).ok()).toBe(true);
    await expect
      .poll(
        async () => {
          await resto.goto(bookingUrl);
          return resto.getByText("Client remercié par email").count();
        },
        { timeout: 15_000 },
      )
      .toBe(1);
    // Nothing else changes for the restaurateur: no new button.
    await expect(resto.getByRole("button", { name: /remerci/i })).toHaveCount(0);

    // The unsubscribe link of the email (signed), confirmed with a button.
    const href = (await resto.locator('a[href*="/customers/"]').first().getAttribute("href")) ?? "";
    const customerId = Number(/customers\/(\d+)/.exec(href)?.[1]);
    const sig = createHmac("sha256", E2E_SESSION_SECRET)
      .update(`unsubscribe:${customerId}`)
      .digest("hex")
      .slice(0, 32);
    await admin.goto(`/desinscription/${customerId}.${sig}?lang=fr`);
    await admin.getByRole("button", { name: "Me désinscrire" }).click();
    await expect(admin.getByText("C'est noté : vous ne recevrez plus ces emails.")).toBeVisible();
    await admin.goto(`/desinscription/${customerId}.${"0".repeat(32)}?lang=fr`);
    await expect(admin.getByText("Ce lien n'est pas valide.")).toBeVisible();
  });

  await test.step("special nights: the admin's button, the restaurateur's dates, the customer's choice", async () => {
    const THURSDAY = nextWeekday(4, 9); // Maison L: lunch and dinner (19h–23h)
    await admin.goto("/admin/maison-l");
    await admin.check('input[name="special_enabled"]');
    await admin.fill('input[name="special_label"]', "Open Wings");
    await admin.fill('input[name="special_description"]', "Ailes de poulet à volonté");
    await admin.fill('input[name="special_sittings"]', "19:00-23:00");
    await admin.getByRole("button", { name: "Enregistrer la fiche" }).click();
    await expect(admin.getByText("Restaurant enregistré.")).toBeVisible();

    // No date coming up yet.
    const page = await restaurantSite(browser);
    const form = page.frameLocator("#reserver iframe");
    await expect(form.locator('input[type="date"]')).toBeVisible();
    // On, but no night scheduled yet: the button shows, and choosing it says so instead of the form.
    await form.getByText("Open Wings", { exact: true }).click();
    await expect(form.getByRole("status")).toContainText("Pas de soirée « Open Wings » programmée");
    await expect(form.getByRole("button", { name: /Envoyer/ })).toHaveCount(0);
    await form.getByText("Réservation classique", { exact: true }).click();
    await expect(form.locator('input[type="date"]')).toBeVisible();

    // The restaurateur adds a Thursday in Réglages.
    await resto.goto("/app/maison-l/settings");
    await resto.getByLabel("Nouvelle date").fill(THURSDAY);
    await resto.getByRole("button", { name: "Ajouter la date" }).click();
    await expect(resto.getByText("Date ajoutée.")).toBeVisible();

    // A regular booking that Thursday has no evening times left; the special night has them.
    await page.reload();
    await form.locator('input[type="date"]').fill(THURSDAY);
    await expect(form.getByText(/« Open Wings » a lieu ce jour-là/)).toBeVisible();
    await expect(form.locator('select[name="time"] option[value="20:00"]')).toHaveCount(0);
    await expect(form.locator('select[name="time"] option[value="12:00"]')).toHaveCount(1);
    await form.getByText("Open Wings", { exact: true }).click();
    await expect(form.getByText("Ailes de poulet à volonté")).toBeVisible();
    await expect(form.locator(`select option[value="${THURSDAY}"]`)).toHaveCount(1);
    await expect(form.locator('select[name="time"] option:not([disabled])')).toHaveText([
      "19h",
      "19h30",
      "20h",
      "20h30",
      "21h",
      "21h30",
      "22h",
    ]);
    await form.getByLabel("Heure").selectOption("20:00");
    await form.locator('input[name="name"]').fill("Nora Wings");
    await form.locator('input[name="email"]').fill("nora@example.com");
    await form.locator('button[type="submit"]').click();
    await expectSent(form);

    // The restaurateur sees the night and the booking.
    await resto.goto(`/app/maison-l?date=${THURSDAY}`);
    await expect(resto.getByText("Open Wings · 19h–23h")).toBeVisible();
    await expect(resto.locator("li").filter({ hasText: "Nora Wings" }).getByText("Open Wings")).toBeVisible();
  });

  await test.step("on a small phone, no page of the dashboard is wider than the screen", async () => {
    const phone = await admin.context().newPage();
    await phone.setViewportSize({ width: 320, height: 640 });
    // A long web address and a long email, which cannot be cut at a space.
    await phone.goto("/admin/le-petit-test");
    await phone.fill('input[name="website"]', "https://preview-du-petit-test.restaurants.example.com");
    await phone.getByRole("button", { name: "Enregistrer la fiche" }).click();
    await expect(phone.getByText("Restaurant enregistré.")).toBeVisible();
    await phone.goto("/app/le-petit-test/new");
    await phone.fill('input[name="date"]', TUESDAY);
    await phone.fill('input[name="firstName"]', "Camille");
    await phone.fill('input[name="email"]', "camille.martin.reservations@entreprise-familiale.example.com");
    await phone.getByRole("button", { name: "Enregistrer la réservation" }).click();
    await phone.waitForURL(/\/reservations\/\d+/);
    const booking = new URL(phone.url()).pathname;
    const customer = (await phone.getByRole("link", { name: "Fiche client" }).getAttribute("href")) ?? "";
    const space = "/app/le-petit-test";
    for (const path of [
      "/admin",
      "/admin/new",
      "/admin/maison-l",
      "/admin/le-petit-test",
      `${space}?date=${TUESDAY}`,
      `${space}/new`,
      `${space}/settings`,
      booking,
      customer,
    ]) {
      await phone.goto(path);
      const width = await phone.evaluate(() => document.documentElement.scrollWidth);
      expect.soft(width, path).toBe(320);
    }
    await phone.close();
  });
});
