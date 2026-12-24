import { type Browser, expect, type Page, test } from "@playwright/test";
import type { Menu } from "@/modules/websites/menu";

/**
 * Websites: the restaurateur changes the menu, each publication is a commit in the repository of the website.
 * GitHub, Cloudflare's builds and the public website are played by tests/fake-github.ts, which starts with the
 * server. Runs after flow.spec.ts on the same database, or alone.
 */

const GITHUB = "http://localhost:4100";
const REPO = "locabey/site-seul";
const ADMIN = { email: "admin@example.com", password: "motdepasse-admin-1" };
const PASSWORD = "motdepasse-carte-1";
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const alertIn = (page: Page) => page.locator("form [role=alert]");

type Repo = { commits: { message: string; changed: string[]; author: string }[]; menu: Menu };

/**
 * Plays the part of Cloudflare (`deploy`: the public website shows the last commit) or of somebody who changes the
 * file by hand (`menu`), then reads the repository.
 */
async function repo(order: { deploy?: boolean; build?: "failure"; menu?: Menu } = {}): Promise<Repo> {
  const res = await fetch(`${GITHUB}/control/${REPO}`, { method: "POST", body: JSON.stringify(order) });
  return (await res.json()) as Repo;
}

async function signInAdmin(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/setup");
  const code = page.getByLabel("Code d'installation");
  if (await code.isVisible()) await code.fill("e2e-setup");
  else await page.goto("/login");
  await page.getByLabel(/email/i).fill(ADMIN.email);
  await page.getByLabel("Mot de passe").fill(ADMIN.password);
  await page.getByRole("button").last().click();
  await page.waitForURL("**/admin/reservations");
  return page;
}

/** Activates an account from the sheet of its client, open in `admin`, then signs in with it on a phone. */
async function activate(browser: Browser, admin: Page, email: string): Promise<Page> {
  const account = admin.locator("li", { hasText: email });
  await account.getByRole("button", { name: "Lien d'activation" }).click();
  const link = await account.getByLabel("Lien", { exact: true }).inputValue();
  const page = await (await browser.newContext(PHONE)).newPage();
  await page.goto(link);
  for (const field of await page.locator('input[type="password"]').all()) await field.fill(PASSWORD);
  await page.getByRole("button", { name: /Enregistrer/ }).click();
  await page.waitForURL("**/app/**");
  return page;
}

const tabs = (page: Page) =>
  page.getByRole("navigation", { name: "Navigation du restaurant" }).getByRole("link").allInnerTexts();

/** A real picture, larger than what the website needs. */
async function picture(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 2000, height: 1500 });
    const context = canvas.getContext("2d");
    if (!context) return "";
    context.fillStyle = "#b5651d";
    context.fillRect(0, 0, 2000, 1500);
    context.fillStyle = "#f4eee1";
    context.arc(1000, 750, 500, 0, 7);
    context.fill();
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  });
  return { name: "plat.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

const openMenu = async (admin: Page) => {
  await admin.getByLabel(/Le client peut modifier sa carte/).check();
  await admin.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(admin.getByText("Site enregistré.")).toBeVisible();
};

test("website → menu of the restaurateur → commit → website", async ({ browser }) => {
  test.setTimeout(180_000);
  const admin = await signInAdmin(browser);
  let resto: Page;

  await test.step("GitHub is connected from the admin", async () => {
    await admin.getByRole("link", { name: "Sites web" }).click();
    await admin.getByRole("link", { name: "Connecter GitHub" }).first().click();
    await admin.getByRole("button", { name: "Connecter GitHub" }).click();
    await admin.waitForURL("**/admin/sites/github");
    await expect(admin.getByText("GitHub est connecté.")).toBeVisible();
    await expect(admin.getByText(REPO)).toBeVisible();
    // The way back only works for the admin who left, with the signature they left with.
    await admin.goto(`/admin/sites/github/callback?code=e2e-code&state=${Date.now() + 60_000}.abc`);
    await expect(admin.getByText(/La connexion n'a pas abouti/)).toBeVisible();
  });

  await test.step("a client with a website only: nothing to see before the menu is open", async () => {
    await admin.goto("/admin/sites/new");
    await admin.getByLabel("Nom du client").fill("Site Seul");
    await admin.getByLabel("Adresse du site").fill(`${GITHUB}/accueil`);
    await admin.getByLabel("Repo GitHub").selectOption(REPO);
    await admin.getByLabel(/Email du restaurateur/).fill("carte@example.com");
    await admin.getByRole("button", { name: "Ajouter le site" }).click();
    await admin.waitForURL(/\/admin\/sites\/site-seul\?created=1&invite=manual/);
    await expect(admin.getByText("5 plats dans 3 catégories, en français, anglais.")).toBeVisible();
    await expect(admin.getByText("Tout est traduit")).toBeVisible();

    resto = await activate(browser, admin, "carte@example.com");
    await expect(resto.getByText("Votre espace est en cours de préparation.")).toBeVisible();
    expect((await resto.request.get("/app/site-seul/carte")).status()).toBe(404);
  });

  await test.step("a test publication changes nothing but the version file", async () => {
    await admin.getByRole("button", { name: "Tester la mise en ligne" }).click();
    await expect(admin.getByText("Mise en ligne en cours.")).toBeVisible();
    const { commits } = await repo({ deploy: true });
    expect(commits.at(-1)?.changed).toEqual(["public/carte-photos/version.json"]);
    await expect(admin.getByText("En ligne", { exact: true })).toBeVisible({ timeout: 15_000 });
    await openMenu(admin);
    await resto.goto("/");
    await resto.waitForURL("**/app/site-seul/carte");
    expect(await tabs(resto)).toEqual(["Ma carte"]);
  });

  await test.step("a new dish needs a photo; extras are optional", async () => {
    await resto.locator("#c-mezze").getByRole("link", { name: "Ajouter un plat" }).click();
    await resto.getByLabel("Nom", { exact: true }).fill("Moutabal");
    await resto.getByLabel("Description").fill("Aubergine fumée, tahini");
    await resto.getByLabel("Prix", { exact: true }).fill("9,5");
    const add = resto.getByRole("button", { name: "Ajouter à la carte" });
    await add.click();
    await expect(alertIn(resto)).toHaveText("Ajoutez une photo du plat.");
    // What was typed is still there.
    await resto.locator('input[type="file"]').setInputFiles(await picture(resto));
    await expect(resto.getByAltText("Aperçu du plat")).toBeVisible();
    await resto.getByRole("button", { name: "Ajouter un supplément" }).click();
    await resto.getByLabel("Nom du supplément 1").fill("Pain pita");
    await resto.getByLabel("Prix du supplément 1").fill("1,50");
    await add.click();
    await resto.waitForURL(/\/carte#moutabal-/);
    const row = resto.locator("li", { hasText: "Moutabal" });
    await expect(row.getByText("Nouveau")).toBeVisible();
    await expect(row).toBeInViewport();
    // Its photo is not in the repository yet; the one of the first dish is only there.
    const size = () => row.locator("img").evaluate((img) => (img as HTMLImageElement).naturalWidth);
    await expect.poll(size).toBe(480);
    const existing =
      (await resto.locator("li", { hasText: "Houmous" }).locator("img").getAttribute("src")) ?? "";
    const photo = await resto.request.get(existing);
    expect([photo.status(), photo.headers()["content-type"]]).toEqual([200, "image/jpeg"]);
    expect((await resto.request.get(existing.replace(/path=.*/, "path=src%2Findex.ts"))).status()).toBe(404);
    await expect(resto.getByText("1 changement à publier")).toBeVisible();
  });

  await test.step("price, sold out, order; a dish of the home page stays", async () => {
    await resto.getByRole("link", { name: /Taboulé/ }).click();
    await resto.getByLabel("Prix", { exact: true }).fill("18");
    await resto.getByRole("button", { name: "Enregistrer" }).click();
    await resto.waitForURL(/\/carte#taboule/);

    await resto.getByRole("link", { name: /Falafel/ }).click();
    await resto.getByRole("button", { name: "Masquer (épuisé)" }).click();
    await expect(resto.getByRole("button", { name: "Afficher de nouveau" })).toBeVisible();
    await resto.getByRole("link", { name: "Ma carte" }).last().click();

    await resto.locator("#c-mezze").getByRole("link", { name: "Ordre" }).click();
    await resto.getByRole("button", { name: "Monter Taboulé" }).click();
    await resto.getByRole("button", { name: "Enregistrer l'ordre" }).click();
    await resto.waitForURL(/\/carte#c-mezze/);

    await resto.getByRole("link", { name: /Houmous/ }).click();
    await expect(resto.getByText(/contactez Locabey/)).toBeVisible();
    await expect(resto.getByRole("button", { name: "Supprimer" })).toHaveCount(0);
  });

  await test.step("one publication, one commit, only the menu and its photos", async () => {
    const before = (await repo()).commits.length;
    await resto.goto("/app/site-seul/carte");
    await resto.getByRole("link", { name: "Voir et publier" }).click();
    await expect(resto.getByText("Prix 8 € → 18 €")).toBeVisible();
    // A price that moves a lot has to be confirmed.
    const publish = resto.getByRole("button", { name: "Publier sur mon site" });
    await publish.click();
    await expect(resto).toHaveURL(/\/carte\/publish$/);
    await resto.getByLabel("Ces prix sont corrects").check();
    await publish.click();
    await resto.waitForURL(/\/carte$/);
    await expect(resto.getByText("Mise en ligne en cours.")).toBeVisible();

    const { commits, menu } = await repo({ deploy: true });
    expect(commits).toHaveLength(before + 1);
    const commit = commits.at(-1);
    const dishes = menu.categories[0]?.items ?? [];
    const added = dishes.find((d) => d.name.fr === "Moutabal");
    expect(commit?.changed).toEqual(
      [
        "content/carte.json",
        added?.photo?.small,
        added?.photo?.large,
        "public/carte-photos/version.json",
      ].sort(),
    );
    // The repositories are public: nobody's name or address in them.
    expect(commit?.message).toMatch(/^Carte : 4 changements\n/);
    expect(JSON.stringify(commit)).not.toContain("example.com");
    expect(dishes.map((d) => d.id)).toEqual(["houmous", "taboule", "falafel", added?.id]);
    expect(dishes[2]).toMatchObject({ hidden: true });
    expect(added).toMatchObject({ prices: [{ amount: 950 }], addons: [{ amount: 150 }] });
    await expect(resto.getByText(/Dernière mise en ligne le/)).toBeVisible({ timeout: 15_000 });
    await expect(resto.getByText(/à publier/)).toHaveCount(0);
  });

  await test.step("a failed build leaves the website as it was, and can be tried again", async () => {
    await resto.getByRole("link", { name: /Reine/ }).click();
    await resto.getByLabel("Prix, L · 30 cm").fill("12,50");
    await resto.getByLabel("Prix, XL · 36 cm").fill("15");
    await resto.getByRole("button", { name: "Enregistrer" }).click();
    await resto.getByRole("link", { name: "Voir et publier" }).click();
    await resto.getByRole("button", { name: "Publier sur mon site" }).click();
    await expect(resto.getByText("Mise en ligne en cours.")).toBeVisible();
    await repo({ build: "failure" });
    await expect(resto.getByText(/Votre site montre toujours la carte d'avant/)).toBeVisible({
      timeout: 15_000,
    });
    await admin.goto("/admin/sites/site-seul");
    await expect(admin.getByText(/Le build Cloudflare a échoué/)).toBeVisible();

    await resto.getByRole("button", { name: "Réessayer" }).click();
    await expect(resto.getByText("Mise en ligne en cours.")).toBeVisible();
    await repo({ deploy: true });
    await expect(resto.getByText(/Dernière mise en ligne le/)).toBeVisible({ timeout: 15_000 });
  });

  await test.step("the new texts wait for their translation, which leaves unpublished changes alone", async () => {
    await resto.getByRole("link", { name: /Cola/ }).click();
    await resto.getByLabel("Prix", { exact: true }).fill("4");
    await resto.getByRole("button", { name: "Enregistrer" }).click();
    await resto.waitForURL(/\/carte#cola/);

    await admin.goto("/admin/sites/site-seul");
    await admin.getByRole("link", { name: "Traduire" }).click();
    const text = (name: RegExp) => admin.getByRole("group", { name });
    await text(/^Nom ?Moutabal$/)
      .getByRole("button", { name: "Reprendre le français" })
      .click();
    await text(/Aubergine fumée, tahini$/)
      .getByRole("textbox")
      .fill("Smoked aubergine, tahini");
    await admin.getByRole("button", { name: "Publier les traductions" }).click();
    await admin.waitForURL("**/admin/sites/site-seul");
    await expect(admin.getByText("1 texte à traduire")).toBeVisible();
    const { menu } = await repo({ deploy: true });
    const added = menu.categories[0]?.items.at(-1);
    expect(added?.name).toEqual({ fr: "Moutabal", en: "Moutabal" });
    expect(added?.description?.en).toBe("Smoked aubergine, tahini");
    expect(menu.categories[2]?.items[0]?.prices).toEqual([{ amount: 350 }]);
    await resto.goto("/app/site-seul/carte");
    await expect(resto.getByText("1 changement à publier")).toBeVisible();
  });

  await test.step("the same dish changed on both sides: the restaurateur chooses", async () => {
    const { menu } = await repo();
    const cola = menu.categories[2]?.items[0];
    if (cola) cola.prices = [{ amount: 380 }];
    await repo({ menu });
    await resto.getByRole("link", { name: "Voir et publier" }).click();
    await expect(resto.getByText("Prix : 3,80 €")).toBeVisible();
    await expect(resto.getByRole("button", { name: "Publier sur mon site" })).toHaveCount(0);
    await resto.getByLabel(/Votre version/).check();
    await resto.getByRole("button", { name: "Garder ces versions" }).click();
    await expect(resto.getByText("Prix 3,80 € → 4 €")).toBeVisible();
    await resto.getByRole("link", { name: "Ma carte" }).last().click();
  });

  await test.step("back to the menu of the first day", async () => {
    await resto.getByRole("link", { name: "Historique" }).click();
    resto.once("dialog", (dialog) => dialog.accept());
    const origin = resto.locator("li", { hasText: "Carte d'origine" });
    await origin.getByRole("button", { name: "Revenir à cette version" }).click();
    await resto.waitForURL(/\/carte\/publish$/);
    await expect(resto.getByText("Supprimé", { exact: true })).toBeVisible();
    const confirm = resto.getByLabel("Ces prix sont corrects");
    if (await confirm.isVisible()) await confirm.check();
    await resto.getByRole("button", { name: "Publier sur mon site" }).click();
    await resto.waitForURL(/\/carte$/);
    const { menu } = await repo({ deploy: true });
    expect(menu.categories[0]?.items.map((d) => [d.id, d.hidden ?? false])).toEqual([
      ["houmous", false],
      ["falafel", false],
      ["taboule", false],
    ]);
  });

  await test.step("bookings and website in one account; « Équipe » does not see the menu", async () => {
    await admin.goto("/admin/reservations/maison-l");
    await admin.getByRole("link", { name: "Ajouter son site web" }).click();
    await expect(admin.getByLabel("Adresse du site")).not.toHaveValue("");
    await admin.getByLabel("Repo GitHub").selectOption("locabey/maison-l");
    await admin.getByRole("button", { name: "Ajouter le site" }).click();
    await admin.waitForURL(/\/admin\/sites\/maison-l\?created=1/);
    await openMenu(admin);
    const form = admin.locator('form:has(h3:text("Ajouter un compte"))');
    for (const [email, role] of [
      ["responsable@example.com", "owner"],
      ["equipe@example.com", "staff"],
    ] as const) {
      await form.getByLabel("Email").fill(email);
      await form.getByLabel("Rôle").selectOption(role);
      await form.getByRole("button", { name: "Ajouter et inviter" }).click();
      await expect(admin.locator("li", { hasText: email })).toBeVisible();
    }
    const owner = await activate(browser, admin, "responsable@example.com");
    expect(await tabs(owner)).toEqual(["Réservations", "Ajouter", "Ma carte", "Réglages"]);
    const staff = await activate(browser, admin, "equipe@example.com");
    expect(await tabs(staff)).toEqual(["Réservations", "Ajouter", "Réglages"]);
    for (const page of [owner, staff]) {
      expect((await page.request.get("/app/site-seul/carte")).status()).toBe(404);
      expect((await page.request.get("/admin/sites")).status()).toBe(404);
    }
    expect((await staff.request.get("/app/maison-l/carte")).status()).toBe(404);
  });

  await test.step("bookings added later: same account, more tabs", async () => {
    await admin.goto("/admin/sites/site-seul");
    await admin.getByRole("link", { name: "Ajouter les réservations" }).click();
    await admin.getByLabel(/Couverts en même temps/).fill("30");
    await admin.getByLabel("Email de réservation").fill("contact@example.com");
    await admin.getByRole("button", { name: "Ajouter les réservations" }).click();
    await admin.waitForURL(/\/admin\/reservations\/site-seul\?created=1/);
    await resto.goto("/app/site-seul");
    expect(await tabs(resto)).toEqual(["Réservations", "Ajouter", "Ma carte", "Réglages"]);
  });
});
