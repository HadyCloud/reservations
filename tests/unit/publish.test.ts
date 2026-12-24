import type { D1Database } from "@cloudflare/workers-types";
import { listChanges } from "@/modules/websites/changes";
import { removeDish, saveDish } from "@/modules/websites/edit";
import { commitFiles, createdApp, listRepos } from "@/modules/websites/github";
import { findItem, MENU_PATH, type Menu, serializeMenu, VERSION_PATH } from "@/modules/websites/menu";
import {
  editDraft,
  fingerprint,
  openDraft,
  publishAgain,
  publishMenu,
  publishTest,
  publishTranslations,
  refreshPublication,
  restoreVersion,
  type SiteContext,
} from "@/modules/websites/publish";
import {
  getDraft,
  getWebsiteByClient,
  hasPhoto,
  insertPhoto,
  insertWebsite,
  listPublications,
  listWebsites,
} from "@/modules/websites/repo";
import { FakeGithub, type FakeRepo } from "../fake-github";
import { jpeg, MENU } from "../menu-fixture";
import { createTestDb } from "./d1-shim";

const ADMIN = 1;
const OWNER = 2;

let github: FakeGithub;
let repo: FakeRepo;
let db: D1Database;
let ctx: SiteContext;

beforeAll(async () => {
  github = await new FakeGithub().start();
});
afterAll(() => github.stop());

let count = 0;
beforeEach(async () => {
  // Another repository each time: the tokens are kept from one test to the next, as in production.
  count++;
  repo = github.add(`locabey/site-${count}`, {
    [MENU_PATH]: serializeMenu(MENU),
    "src/index.ts": "// the website",
    "public/images/houmous.jpg": "photo",
  });
  github.requests.length = 0;
  db = createTestDb();
  await db.exec(`
    INSERT INTO users (id, email, name, is_platform_admin) VALUES (1, 'admin@x.fr', 'Boss', 1), (2, 'chef@x.fr', 'Chef', 0);
    INSERT INTO clients (id, slug, name) VALUES (1, 'maison', 'Maison');
  `);
  const details = { publicUrl: github.site(repo), repo: repo.name, branch: "main", menuOpen: true };
  await insertWebsite(db, "maison", details).run();
  const site = await getWebsiteByClient(db, 1);
  if (!site) throw new Error("no website");
  const app = { id: github.appId, slug: github.slug, privateKey: github.privateKey };
  ctx = { db, gh: { api: github.url, app }, site };
});

/** Applies a change to the draft, as the pages do. */
const change = async (edit: (menu: Menu, base: Menu) => Menu) => {
  const result = await editDraft(ctx, ({ base, content }) => ({
    ok: true as const,
    menu: edit(content, base),
  }));
  if (!result.ok) throw new Error("not saved");
};
const price = (id: string, amount: number) => (menu: Menu) => {
  const next = structuredClone(menu);
  const item = findItem(next, id)?.item;
  if (item) item.prices = [{ amount }];
  return next;
};
/** Publishes what is on the screen. */
const publish = async (pricesConfirmed = false) => {
  const draft = await getDraft(db, ctx.site.id);
  if (!draft) throw new Error("no draft");
  const seen = fingerprint(listChanges(draft.base, draft.content));
  return publishMenu(ctx, OWNER, { seen, pricesConfirmed });
};
const last = async () => {
  const [publication] = await listPublications(db, ctx.site.id, { limit: 1, tests: true });
  if (!publication) throw new Error("no publication");
  return publication;
};

it("creates the GitHub App and lists the repositories it can write to", async () => {
  expect(await createdApp(github.url, "e2e-code")).toEqual(ctx.gh?.app);
  await expect(createdApp(github.url, "other")).rejects.toThrow("GitHub a répondu");
  expect(await listRepos(ctx.gh as NonNullable<typeof ctx.gh>)).toContain(repo.name);
});

it("asks GitHub for the menu once a minute at most", async () => {
  const first = await openDraft(ctx);
  expect([first.problem, first.draft?.content]).toEqual([null, MENU]);
  const requests = github.requests.length;
  await openDraft(ctx);
  expect(github.requests).toHaveLength(requests);
  await openDraft(ctx, { force: true });
  expect(github.requests).toHaveLength(requests + 1);
});

it("publishes in a single commit the menu, its new photos and nothing else", async () => {
  await openDraft(ctx);
  await insertPhoto(db, ctx.site.id, { id: "abcd1234", small: jpeg(480, 360), large: jpeg(1280, 960) });
  await insertPhoto(db, ctx.site.id, { id: "unused00", small: jpeg(480, 360), large: jpeg(1280, 960) });
  await change((menu, base) => {
    const result = saveDish(base, menu, null, {
      name: "Kebbé",
      description: "Boulgour, bœuf",
      category: "mezze",
      prices: [{ label: "", value: "9,50" }],
      addons: [{ from: null, name: "Sauce", price: "1" }],
      tags: [],
      photo: "abcd1234",
    });
    if (!result.ok) throw new Error(result.message);
    return result.menu;
  });
  await change(price("falafel", 950));
  const before = repo.head;

  const result = await publish();

  const publication = await last();
  expect(result).toEqual({ ok: true, id: publication.id });
  expect(repo.commits).toHaveLength(2);
  const dish = repo.json<Menu>(MENU_PATH).categories[0]?.items.at(-1);
  expect(dish).toMatchObject({ name: { fr: "Kebbé" }, addons: [{ name: { fr: "Sauce" }, amount: 100 }] });
  const { small = "", large = "" } = dish?.photo ?? {};
  expect(repo.head.changed).toEqual([MENU_PATH, VERSION_PATH, small, large].sort());
  expect(repo.head.files.get(large)?.toString("base64")).toBe(jpeg(1280, 960));
  expect(repo.json(VERSION_PATH)).toMatchObject({ publication: publication.id });
  // The repositories are often public.
  expect(repo.head.message).toBe(
    "Carte : 2 changements\n\n- Falafel : prix 9\u00a0€ → 9,50\u00a0€\n- Nouveau plat : Kebbé, 9,50\u00a0€",
  );
  expect(publication).toMatchObject({
    kind: "menu",
    status: "building",
    commit_sha: repo.head.oid,
    parent_sha: before.oid,
    author: "Chef",
  });
  // Nothing left to publish, and the photo has left the database.
  const draft = await openDraft(ctx, { force: true });
  expect(listChanges(draft.draft?.base as Menu, draft.draft?.content as Menu)).toEqual([]);
  expect([await hasPhoto(db, 1, "abcd1234"), await hasPhoto(db, 1, "unused00")]).toEqual([false, true]);
  expect(await publish()).toMatchObject({ ok: false, message: "Aucun changement à mettre en ligne." });
});

it("is online once the public website serves the publication, and not before", async () => {
  await openDraft(ctx);
  await change(price("falafel", 950));
  await publish();
  expect(await refreshPublication(ctx, await last())).toBe("building");
  // Built, but the visitors still get the former version.
  repo.build = "success";
  expect(await refreshPublication(ctx, await last())).toBe("building");
  repo.deploy();
  expect(await refreshPublication(ctx, await last())).toBe("live");
  expect(await last()).toMatchObject({ status: "live", error: null });
});

it("says why a publication is not online", async () => {
  const late = async () => {
    await db.exec("UPDATE menu_publications SET created_at = created_at - 16 * 60 * 1000");
    return refreshPublication(ctx, await last());
  };
  await openDraft(ctx);
  await change(price("falafel", 950));
  await publish();
  repo.build = "failure";
  expect(await refreshPublication(ctx, await last())).toBe("failed");
  expect(await last()).toMatchObject({ error: "build", details_url: expect.stringContaining("cloudflare") });

  await change(price("falafel", 960));
  await publish();
  repo.build = "none";
  expect(await refreshPublication(ctx, await last())).toBe("building");
  expect(await late()).toBe("failed");
  expect((await last()).error).toBe("no_build");

  await change(price("falafel", 970));
  await publish();
  repo.build = "success";
  expect(await late()).toBe("failed");
  expect((await last()).error).toBe("not_live");
  // Fixed later on: the page tells the truth again.
  repo.deploy();
  expect(await refreshPublication(ctx, await last())).toBe("live");
});

it("starts a failed publication again without changing the menu", async () => {
  await openDraft(ctx);
  await change(price("falafel", 950));
  await publish();
  const failed = await last();
  expect(await publishAgain(ctx, OWNER, failed.id)).toMatchObject({ ok: false });
  repo.build = "failure";
  await refreshPublication(ctx, failed);

  expect(await publishAgain(ctx, OWNER, failed.id)).toMatchObject({ ok: true });
  expect(repo.head.changed).toEqual([VERSION_PATH]);
  expect(await last()).toMatchObject({ kind: "menu", status: "building", summary: failed.summary });
  repo.deploy();
  expect(await refreshPublication(ctx, await last())).toBe("live");
});

it("asks to confirm the prices that move a lot", async () => {
  await openDraft(ctx);
  await change(price("falafel", 90));
  expect(await publish()).toMatchObject({ ok: false, message: expect.stringContaining("cochez") });
  expect(repo.commits).toHaveLength(1);
  expect(await publish(true)).toMatchObject({ ok: true });
});

it("publishes on top of a change made on GitHub at the same moment", async () => {
  await openDraft(ctx);
  await change(price("falafel", 950));
  github.beforeCommit = () => repo.push({ "src/index.ts": "// new version of the website" });
  expect(await publish()).toMatchObject({ ok: true });
  expect(repo.commits).toHaveLength(3);
  expect(repo.read("src/index.ts")).toBe("// new version of the website");
  expect(await listPublications(db, ctx.site.id, { limit: 9 })).toHaveLength(1);

  // This time the menu itself changes, on a dish deleted here: nothing goes online before the answer.
  await change((menu) => removeDish(menu, "cola"));
  github.beforeCommit = () => {
    const theirs = price("cola", 400)(repo.json(MENU_PATH));
    repo.push({ [MENU_PATH]: serializeMenu(theirs) });
  };
  expect(await publish()).toMatchObject({
    ok: false,
    message: expect.stringContaining("a changé entre-temps"),
  });
  expect(repo.commits).toHaveLength(4);
  expect((await last()).status).toBe("failed");
  expect((await openDraft(ctx, { force: true })).conflicts).toMatchObject([{ id: "cola" }]);
  expect(await openDraft(ctx, { force: true, choices: { cola: "mine" } })).toMatchObject({ conflicts: [] });
  expect(await publish()).toMatchObject({ ok: true });
  expect(findItem(repo.json<Menu>(MENU_PATH), "cola")).toBeNull();
});

it("lets the menu be edited, not published, while GitHub is down", async () => {
  await openDraft(ctx);
  github.down = 503;
  try {
    const { draft, problem } = await openDraft(ctx, { force: true });
    expect([draft?.content, problem]).toEqual([MENU, expect.stringContaining("503")]);
    await change(price("falafel", 950));
    expect(await publish()).toMatchObject({ ok: false, technical: true });
  } finally {
    github.down = null;
  }
  expect(repo.commits).toHaveLength(1);
  expect(await publish()).toMatchObject({ ok: true });
});

it("reports a repository without a valid menu", async () => {
  repo.push({ [MENU_PATH]: "{}" });
  expect(await openDraft(ctx)).toMatchObject({ draft: null, problem: expect.stringContaining(MENU_PATH) });
  expect(await openDraft({ ...ctx, gh: null })).toMatchObject({
    problem: expect.stringContaining("connecté"),
  });
  const elsewhere = { ...ctx, site: { ...ctx.site, repo: "locabey/nothing" } };
  expect(await openDraft(elsewhere)).toMatchObject({ problem: expect.stringContaining("n'a pas accès") });
  const branch = { ...ctx, site: { ...ctx.site, branch: "test" } };
  expect(await openDraft(branch)).toMatchObject({ problem: expect.stringContaining("« test »") });
});

it("publishes translations without the changes the restaurateur is still working on", async () => {
  await openDraft(ctx);
  await change((menu, base) => {
    const place = findItem(menu, "falafel");
    const result = saveDish(base, menu, "falafel", {
      name: "Falafel maison",
      description: place?.item.description?.fr ?? "",
      category: "mezze",
      prices: [{ label: "", value: "9" }],
      addons: [],
      tags: [],
      photo: null,
    });
    return result.ok ? result.menu : menu;
  });
  expect(await publish()).toMatchObject({ ok: true });
  expect((await listWebsites(db))[0]).toMatchObject({ untranslated: 1, unpublished: 0 });
  await change(price("taboule", 850));

  const translation = { kind: "name" as const, fr: "Falafel maison", lang: "en", value: "Homemade falafel" };
  expect(await publishTranslations(ctx, ADMIN, [translation])).toMatchObject({ ok: true });

  const online = repo.json<Menu>(MENU_PATH);
  expect(findItem(online, "falafel")?.item.name).toEqual({ fr: "Falafel maison", en: "Homemade falafel" });
  expect(findItem(online, "taboule")?.item.prices).toEqual([{ amount: 800 }]);
  expect((await listWebsites(db))[0]).toMatchObject({ untranslated: 0, unpublished: 1 });
  expect(await last()).toMatchObject({ kind: "translations", author: "Locabey" });
  expect(await publishTranslations(ctx, ADMIN, [translation])).toMatchObject({ ok: false });
});

it("tests the deployment without touching the menu, and hides it from the client", async () => {
  expect(await publishTest(ctx, ADMIN)).toMatchObject({ ok: true });
  expect(repo.head.changed).toEqual([VERSION_PATH]);
  expect(await listPublications(db, ctx.site.id, { limit: 9 })).toEqual([]);
  repo.deploy();
  expect(await refreshPublication(ctx, await last())).toBe("live");
});

it("goes back to an older version through a new publication", async () => {
  await openDraft(ctx);
  await insertPhoto(db, 1, { id: "abcd1234", small: jpeg(480, 360), large: jpeg(1280, 960) });
  const withPhoto = (photo: string | null, value: string) => (menu: Menu, base: Menu) => {
    const result = saveDish(base, menu, "falafel", {
      name: "Falafel",
      description: "Fèves et herbes",
      category: "mezze",
      prices: [{ label: "", value }],
      addons: [],
      tags: [],
      photo,
    });
    return result.ok ? result.menu : menu;
  };
  await change(withPhoto("abcd1234", "10"));
  await publish();
  const first = await last();
  await change((menu) => removeDish(menu, "falafel"));
  await publish();

  // The photo is no longer in the database: it is still in the repository.
  expect(await restoreVersion(ctx, first.id, false)).toEqual({ ok: true });
  expect(repo.commits).toHaveLength(3);
  expect(await publish()).toMatchObject({ ok: true });
  const dish = findItem(repo.json<Menu>(MENU_PATH), "falafel")?.item;
  expect(dish).toMatchObject({
    prices: [{ amount: 1000 }],
    photo: { large: expect.stringContaining("abcd1234") },
  });
  expect(repo.head.changed).toEqual([MENU_PATH, VERSION_PATH]);

  // The version from before the very first publication.
  expect(await restoreVersion(ctx, first.id, true)).toEqual({ ok: true });
  expect((await getDraft(db, 1))?.content).toEqual(MENU);
  expect(await restoreVersion(ctx, 999, false)).toMatchObject({ ok: false });
});

it("refuses a photo that is nowhere to be found", async () => {
  await openDraft(ctx);
  await change((menu) => {
    const next = structuredClone(menu);
    const item = findItem(next, "falafel")?.item;
    const path = (size: number) => `public/carte-photos/falafel-zzzz9999-${size}.jpg`;
    if (item) item.photo = { small: path(480), large: path(1280) };
    return next;
  });
  expect(await publish()).toMatchObject({ ok: false, message: expect.stringContaining("« Falafel »") });
  expect(repo.commits).toHaveLength(1);
});

it("writes nothing outside the menu and its photos", async () => {
  const gh = ctx.gh as NonNullable<typeof ctx.gh>;
  for (const path of [
    "src/index.ts",
    ".github/workflows/x.yml",
    "public/carte-photos/../x.jpg",
    "content/x.json",
  ]) {
    const commit = { head: repo.head.oid, headline: "x", files: [{ path, base64: "" }] };
    await expect(commitFiles(gh, repo.name, "main", commit)).rejects.toThrow("Refused to write");
  }
  expect(github.requests).toEqual([]);
});

it("limits the number of publications", async () => {
  for (let i = 0; i < 10; i++) expect(await publishTest(ctx, ADMIN)).toMatchObject({ ok: true });
  expect(await publishTest(ctx, ADMIN)).toMatchObject({
    ok: false,
    message: expect.stringContaining("10 mises"),
  });
});
