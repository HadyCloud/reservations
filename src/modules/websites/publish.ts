import type { D1Database } from "@cloudflare/workers-types";
import { rateLimit } from "@/core/rate-limit";
import {
  type Change,
  type Choice,
  type Conflict,
  changeSentence,
  listChanges,
  mergeMenus,
  restoreDishes,
} from "./changes";
import {
  commitFiles,
  fileExists,
  type Github,
  GithubError,
  type Head,
  type RepoFile,
  readBuild,
  readFile,
  readHead,
} from "./github";
import { MENU_PATH, type Menu, type Photo, parseMenu, serializeMenu, VERSION_PATH } from "./menu";
import { photoOfPath } from "./photos";
import {
  type Draft,
  deletePhotos,
  getDraft,
  getPhoto,
  getPublication,
  insertPublication,
  type Publication,
  type PublicationKind,
  rebaseDraft,
  saveContent,
  setBase,
  setCommit,
  setFailed,
  setLive,
  touchDraft,
  type Website,
} from "./repo";
import { applyTranslations, type Translation } from "./translations";

/**
 * From the draft to the website: the draft follows the file on GitHub, a publication is one commit, and it is
 * "online" once the public website serves its number.
 */

/** What every function here needs. `gh` is null as long as the platform's GitHub App has not been created. */
export type SiteContext = { db: D1Database; gh: Github | null; site: Website };

const NOT_CONNECTED = "GitHub n'est pas encore connecté.";
const NO_REPO = "Aucun repo GitHub n'est renseigné pour ce site.";
const MOVING = "Le site est en train de changer : réessayez dans un instant.";

function connected({ gh, site }: SiteContext): { gh: Github; repo: string } {
  if (!gh) throw new GithubError(0, NOT_CONNECTED);
  if (!site.repo) throw new GithubError(0, NO_REPO);
  return { gh, repo: site.repo };
}

/* ---- Draft ---- */

export type OpenDraft = {
  /** Null when the website's menu has never been read. */
  draft: Draft | null;
  /** Why the draft could not be compared with the website. It can still be edited, not published. */
  problem: string | null;
  /** Dishes changed on both sides: to settle before publishing. */
  conflicts: Conflict[];
  /** Last commit of the branch, when it has just been read. */
  head: string | null;
};

/** Without `force`, GitHub is asked once a minute at most. */
const CHECK_EVERY = 60_000;

/** Opens the draft, brought up to date with the file on GitHub. `choices` settles the conflicts, by dish. */
export async function openDraft(
  ctx: SiteContext,
  o: { force?: boolean; choices?: Record<string, Choice> } = {},
): Promise<OpenDraft> {
  const { db, site } = ctx;
  const now = Date.now();
  let draft = await getDraft(db, site.id);
  const opened = (rest: Partial<OpenDraft> = {}): OpenDraft => ({
    draft,
    problem: null,
    conflicts: [],
    head: null,
    ...rest,
  });
  if (draft && !o.force && now - draft.checkedAt < CHECK_EVERY) return opened();

  let head: Head;
  try {
    const { gh, repo } = connected(ctx);
    head = await readHead(gh, repo, site.branch);
  } catch (e) {
    if (e instanceof GithubError) return opened({ problem: e.message });
    throw e;
  }
  if (!head.menu) return opened({ problem: `Le repo n'a pas encore de fichier ${MENU_PATH}.` });
  const { blob, text } = head.menu;
  if (draft?.baseBlob === blob) {
    await touchDraft(db, site.id, now);
    return opened({ head: head.commit });
  }

  const read = parseMenu(text);
  if (!read.ok) return opened({ problem: `${MENU_PATH} n'est pas valable. ${read.error}` });
  // Somebody else may save the draft at the same moment: start again from what they saved.
  for (let attempt = 0; attempt < 3; attempt++) {
    const merged = draft
      ? mergeMenus(draft.base, draft.content, read.menu, o.choices)
      : { menu: read.menu, conflicts: [] };
    if (merged.conflicts.length) return opened({ conflicts: merged.conflicts, head: head.commit });
    await rebaseDraft(db, site.id, {
      base: read.menu,
      baseCommit: head.commit,
      baseBlob: blob,
      content: merged.menu,
      revision: draft?.revision ?? 0,
      now,
    });
    draft = await getDraft(db, site.id);
    if (draft?.baseBlob === blob) return opened({ head: head.commit });
  }
  return opened({ problem: MOVING });
}

/** Applies a change to the draft. Starts again when the draft was saved elsewhere in between. */
export async function editDraft<T extends { ok: true; menu: Menu } | { ok: false; message: string }>(
  { db, site }: SiteContext,
  change: (draft: Draft) => T | Promise<T>,
): Promise<T | { ok: false; message: string }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const draft = await getDraft(db, site.id);
    if (!draft) return { ok: false, message: "La carte n'est pas encore disponible." };
    const result = await change(draft);
    if (!result.ok || (await saveContent(db, site.id, result.menu, draft.revision))) return result;
  }
  return { ok: false, message: "La carte vient d'être modifiée ailleurs : réessayez." };
}

/* ---- Publications ---- */

/** `technical`: nothing the restaurateur can do about it, the message is for the platform admin. */
export type Published = { ok: true; id: number } | { ok: false; message: string; technical?: boolean };

type Ready = {
  head: string;
  files: RepoFile[];
  headline: string;
  summary: string[];
  after?: (done: { commit: string; menuBlob: string | null }) => Promise<void>;
};

const file = (path: string, text: string): RepoFile => ({
  path,
  base64: Buffer.from(text, "utf8").toString("base64"),
});

/**
 * One publication: `prepare` says what to commit, on top of which commit. If the branch moves in the meantime,
 * everything is prepared again from its new state.
 */
async function publish(
  ctx: SiteContext,
  p: { kind: PublicationKind; userId: number },
  prepare: (gh: Github, repo: string) => Promise<Ready | string>,
): Promise<Published> {
  const { db, site } = ctx;
  let id: number | null = null;
  const refused = async (message: string, technical = false): Promise<Published> => {
    if (id !== null) await setFailed(db, id, "github", null);
    return { ok: false, message, technical };
  };
  try {
    const { gh, repo } = connected(ctx);
    for (let attempt = 0; attempt < 3; attempt++) {
      const ready = await prepare(gh, repo);
      if (typeof ready === "string") return refused(ready);
      if (id === null) {
        if (!(await rateLimit(db, `publish:${site.id}`, 10, 60 * 60 * 1000))) {
          return refused("10 mises en ligne dans l'heure : attendez un peu avant la prochaine.");
        }
        id = await insertPublication(db, { websiteId: site.id, ...p, summary: ready.summary });
      }
      const version = { publication: id, date: new Date().toISOString() };
      const done = await commitFiles(gh, repo, site.branch, {
        head: ready.head,
        headline: ready.headline,
        body: ready.summary.length > 1 ? ready.summary.map((line) => `- ${line}`).join("\n") : "",
        files: [...ready.files, file(VERSION_PATH, `${JSON.stringify(version)}\n`)],
      });
      if (!done) continue;
      await setCommit(db, id, done.commit, ready.head);
      await ready.after?.(done);
      return { ok: true, id };
    }
    return refused(MOVING);
  } catch (e) {
    if (e instanceof GithubError) return refused(e.message, true);
    throw e;
  }
}

const headline = (summary: string[], many: string) => {
  const line = `Carte : ${summary.length === 1 ? summary[0] : many}`;
  return line.length > 72 ? `${line.slice(0, 71)}…` : line;
};

/** Waiting photos a draft can hold: they all leave in the same commit. */
export const MAX_NEW_PHOTOS = 10;

/** Photos of `next` that the published menu does not have. */
export function newPhotos(base: Menu, next: Menu): { id: string; dish: string; paths: Photo }[] {
  const online = new Set(base.categories.flatMap((c) => c.items.flatMap((i) => i.photo?.large ?? [])));
  return next.categories.flatMap((c) =>
    c.items.flatMap(({ name, photo }) => {
      const id = photo && !online.has(photo.large) && photoOfPath(photo.large)?.id;
      return id ? [{ id, dish: name.fr, paths: photo }] : [];
    }),
  );
}

/**
 * Publishes the draft. `seen`: the changes the user has read, as given by `fingerprint`; `pricesConfirmed`: and
 * they have confirmed the prices that move a lot.
 */
export function publishMenu(
  ctx: SiteContext,
  userId: number,
  { seen, pricesConfirmed }: { seen: string; pricesConfirmed: boolean },
): Promise<Published> {
  const { db, site } = ctx;
  return publish(ctx, { kind: "menu", userId }, async (gh, repo) => {
    const { draft, problem, conflicts, head } = await openDraft(ctx, { force: true });
    if (problem) throw new GithubError(0, problem);
    if (!draft || !head) return MOVING;
    if (conflicts.length) return "La carte du site a changé entre-temps : vérifiez les plats concernés.";
    const changes = listChanges(draft.base, draft.content);
    if (!changes.length) return "Aucun changement à mettre en ligne.";
    if (fingerprint(changes) !== seen)
      return "La carte a changé entre-temps : relisez la liste, puis publiez.";
    if (!pricesConfirmed && changes.some((c) => c.jumps.length)) {
      return "Vérifiez les prix qui changent beaucoup, puis cochez la case.";
    }

    const json = serializeMenu(draft.content);
    const checked = parseMenu(json);
    if (!checked.ok) throw new GithubError(0, `La carte n'est pas valable. ${checked.error}`);
    const photos: RepoFile[] = [];
    const added = newPhotos(draft.base, draft.content);
    for (const { id, dish, paths } of added) {
      for (const size of ["small", "large"] as const) {
        const base64 = await getPhoto(db, site.id, id, size);
        if (base64) photos.push({ path: paths[size], base64 });
        // Going back to a former version: photos are never deleted from the repository, so it is still there.
        else if (!(await fileExists(gh, repo, head, paths[size]))) {
          return `La photo du plat « ${dish} » est introuvable : ajoutez-la de nouveau.`;
        }
      }
    }
    const summary = changes.map(changeSentence);
    return {
      head,
      files: [file(MENU_PATH, json), ...photos],
      headline: headline(summary, `${summary.length} changements`),
      summary,
      after: async ({ commit, menuBlob }) => {
        await setBase(db, site.id, { base: checked.menu, baseCommit: commit, baseBlob: menuBlob ?? "" });
        await deletePhotos(
          db,
          site.id,
          added.map((p) => p.id),
        );
      },
    };
  });
}

/** Identifies a list of changes: what is published is exactly what was on the screen. */
export function fingerprint(changes: Change[]): string {
  let hash = 0;
  for (const char of JSON.stringify(changes)) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) | 0;
  return `${changes.length}-${(hash >>> 0).toString(36)}`;
}

/**
 * Publishes translations on their own, straight on the published menu: the changes the restaurateur has not
 * published yet stay in the draft.
 */
export async function publishTranslations(
  ctx: SiteContext,
  userId: number,
  translations: Translation[],
): Promise<Published> {
  const result = await publish(ctx, { kind: "translations", userId }, async (gh, repo) => {
    const head = await readHead(gh, repo, ctx.site.branch);
    const read = head.menu && parseMenu(head.menu.text);
    if (!read?.ok) throw new GithubError(0, `${MENU_PATH} n'est pas lisible.`);
    const { menu, applied } = applyTranslations(read.menu, translations);
    if (!applied) return "Ces textes ont changé entre-temps : rechargez la page.";
    const json = serializeMenu(menu);
    const checked = parseMenu(json);
    if (!checked.ok) return `Une traduction n'est pas valable. ${checked.error}`;
    const summary = [applied === 1 ? "1 traduction ajoutée" : `${applied} traductions ajoutées`];
    return { head: head.commit, files: [file(MENU_PATH, json)], headline: headline(summary, ""), summary };
  });
  // The draft takes the translations in, and the number of texts left is up to date.
  if (result.ok) await openDraft(ctx, { force: true });
  return result;
}

/** Commits only the version file: Cloudflare builds the website again, and nothing changes for its visitors. */
const rebuild = (ctx: SiteContext, p: { kind: PublicationKind; userId: number }, summary: string[]) =>
  publish(ctx, p, async (gh, repo) => {
    const { commit } = await readHead(gh, repo, ctx.site.branch);
    return { head: commit, files: [], headline: headline(summary, `${summary.length} changements`), summary };
  });

/** "Tester la mise en ligne": shows whether a commit really ends up on the public website. */
export const publishTest = (ctx: SiteContext, userId: number): Promise<Published> =>
  rebuild(ctx, { kind: "test", userId }, ["Test de mise en ligne"]);

/** New try for a publication whose commit is in the repository, but that never went online. */
export async function publishAgain(ctx: SiteContext, userId: number, id: number): Promise<Published> {
  const failed = await getPublication(ctx.db, ctx.site.id, id);
  if (failed?.status !== "failed" || !failed.commit_sha) {
    return { ok: false, message: "Cette mise en ligne n'est plus à refaire." };
  }
  return rebuild(ctx, { kind: failed.kind, userId }, failed.summary);
}

/** Puts the dishes of a former version in the draft. `before`: the version just before that publication. */
export async function restoreVersion(
  ctx: SiteContext,
  publicationId: number,
  before: boolean,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const publication = await getPublication(ctx.db, ctx.site.id, publicationId);
  const commit = before ? publication?.parent_sha : publication?.commit_sha;
  if (!commit) return { ok: false, message: "Version introuvable." };
  try {
    const { gh, repo } = connected(ctx);
    const old = parseMenu(await (await readFile(gh, repo, commit, MENU_PATH)).text());
    if (!old.ok) return { ok: false, message: `Cette version n'est pas lisible. ${old.error}` };
    const result = await editDraft(ctx, ({ base }) => {
      const checked = parseMenu(serializeMenu(restoreDishes(base, old.menu)));
      return checked.ok
        ? checked
        : { ok: false as const, message: `Cette version ne convient plus au site. ${checked.error}` };
    });
    return result.ok ? { ok: true } : { ok: false, message: result.message };
  } catch (e) {
    if (e instanceof GithubError) return { ok: false, message: e.message };
    throw e;
  }
}

/* ---- Online or not ---- */

/** Cloudflare needs one to three minutes. After that long, something is wrong. */
const TOO_LONG = 15 * 60 * 1000;

/** Number of the publication the public website serves, null if it has none. */
async function servedPublication(publicUrl: string): Promise<number | null> {
  const path = VERSION_PATH.replace(/^public/, "");
  try {
    const res = await fetch(`${publicUrl}${path}?t=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const { publication } = (await res.json()) as { publication?: unknown };
    return typeof publication === "number" ? publication : null;
  } catch {
    // Not reachable, or a page instead of the file (never published).
    return null;
  }
}

/** Looks at the website, then at Cloudflare's build, and records where the publication stands. */
export async function refreshPublication(ctx: SiteContext, p: Publication): Promise<Publication["status"]> {
  const { db, gh, site } = ctx;
  if (p.status === "live") return "live";
  const served = await servedPublication(site.public_url);
  if (served !== null && served >= p.id) {
    await setLive(db, site.id, p.id);
    return "live";
  }
  if (p.status === "failed") return "failed";
  const build =
    gh && site.repo && p.commit_sha
      ? await readBuild(gh, site.repo, p.commit_sha).catch((e) => {
          if (e instanceof GithubError) return null;
          throw e;
        })
      : null;
  const late = Date.now() - p.created_at > TOO_LONG;
  if (build?.state === "failure") await setFailed(db, p.id, "build", build.url);
  else if (late && !p.commit_sha) await setFailed(db, p.id, "github", null);
  else if (late && build?.state === "none") await setFailed(db, p.id, "no_build", null);
  else if (late) await setFailed(db, p.id, "not_live", build?.url ?? null);
  else return "building";
  return "failed";
}
