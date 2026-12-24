import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import { compactMenu, type Menu } from "./menu";
import { translationTasks } from "./translations";

/** SQL of the websites. Every query about a menu is scoped by `website_id`. */

export type Website = {
  id: number;
  client_id: number;
  public_url: string;
  repo: string | null;
  branch: string;
  menu_open: number;
};

const WEBSITE = "id, client_id, public_url, repo, branch, menu_open";

export async function getWebsiteByClient(db: D1Database, clientId: number): Promise<Website | null> {
  return db.prepare(`SELECT ${WEBSITE} FROM websites WHERE client_id = ?`).bind(clientId).first<Website>();
}

export type WebsiteDetails = { publicUrl: string; repo: string | null; branch: string; menuOpen: boolean };

/** Statement, to run in the same batch as the creation of the client. */
export function insertWebsite(db: D1Database, clientSlug: string, d: WebsiteDetails): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO websites (client_id, public_url, repo, branch, menu_open)
       VALUES ((SELECT id FROM clients WHERE slug = ?), ?, ?, ?, ?)`,
    )
    .bind(clientSlug, d.publicUrl, d.repo, d.branch, d.menuOpen ? 1 : 0);
}

/**
 * Another branch: the draft is compared with it at the next opening. Another repository: the draft has nothing to
 * do with it, so it is deleted with its photos.
 */
export async function updateWebsite(db: D1Database, site: Website, d: WebsiteDetails): Promise<void> {
  await db.batch([
    db
      .prepare("UPDATE websites SET public_url = ?, repo = ?, branch = ?, menu_open = ? WHERE id = ?")
      .bind(d.publicUrl, d.repo, d.branch, d.menuOpen ? 1 : 0, site.id),
    ...(d.repo === site.repo
      ? [db.prepare("UPDATE menu_drafts SET checked_at = 0 WHERE website_id = ?").bind(site.id)]
      : [
          db.prepare("DELETE FROM menu_drafts WHERE website_id = ?").bind(site.id),
          db.prepare("DELETE FROM menu_photos WHERE website_id = ?").bind(site.id),
        ]),
  ]);
}

/* ---- Draft ---- */

export type Draft = {
  /** The published menu the draft starts from. */
  base: Menu;
  baseCommit: string;
  baseBlob: string;
  /** The menu with the changes not online yet. */
  content: Menu;
  revision: number;
  checkedAt: number;
};

type DraftRow = {
  base: string;
  base_commit: string;
  base_blob: string;
  content: string;
  revision: number;
  checked_at: number;
};

/** The stored menus were checked before being written: no need to do it again. */
export async function getDraft(db: D1Database, websiteId: number): Promise<Draft | null> {
  const row = await db
    .prepare(
      "SELECT base, base_commit, base_blob, content, revision, checked_at FROM menu_drafts WHERE website_id = ?",
    )
    .bind(websiteId)
    .first<DraftRow>();
  if (!row) return null;
  const base = JSON.parse(row.base) as Menu;
  return {
    base,
    baseCommit: row.base_commit,
    baseBlob: row.base_blob,
    content: row.content === row.base ? base : (JSON.parse(row.content) as Menu),
    revision: row.revision,
    checkedAt: row.checked_at,
  };
}

type Base = { base: Menu; baseCommit: string; baseBlob: string };

/**
 * First opening, or the website's file changed: new base, and the draft on top of it. Does nothing when the draft
 * is no longer at `revision` (saved elsewhere in between).
 */
export async function rebaseDraft(
  db: D1Database,
  websiteId: number,
  d: Base & { content: Menu; revision: number; now: number },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO menu_drafts (website_id, base, base_commit, base_blob, content, untranslated, checked_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (website_id) DO UPDATE SET base = ?2, base_commit = ?3, base_blob = ?4, content = ?5,
         untranslated = ?6, checked_at = ?7, revision = revision + 1
       WHERE revision = ?8`,
    )
    .bind(
      websiteId,
      compactMenu(d.base),
      d.baseCommit,
      d.baseBlob,
      compactMenu(d.content),
      translationTasks(d.base).length,
      d.now,
      d.revision,
    )
    .run();
}

/** After a publication: what was published becomes the base. The draft itself does not move. */
export async function setBase(db: D1Database, websiteId: number, d: Base): Promise<void> {
  await db
    .prepare(
      `UPDATE menu_drafts SET base = ?, base_commit = ?, base_blob = ?, untranslated = ?, revision = revision + 1
       WHERE website_id = ?`,
    )
    .bind(compactMenu(d.base), d.baseCommit, d.baseBlob, translationTasks(d.base).length, websiteId)
    .run();
}

export async function touchDraft(db: D1Database, websiteId: number, now: number): Promise<void> {
  await db.prepare("UPDATE menu_drafts SET checked_at = ? WHERE website_id = ?").bind(now, websiteId).run();
}

/** Saves a change made on `revision`. False when the draft was saved elsewhere in between. */
export async function saveContent(
  db: D1Database,
  websiteId: number,
  content: Menu,
  revision: number,
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      "UPDATE menu_drafts SET content = ?, revision = revision + 1 WHERE website_id = ? AND revision = ?",
    )
    .bind(compactMenu(content), websiteId, revision)
    .run();
  return meta.changes > 0;
}

/* ---- Photos waiting for the publication ---- */

/** Also clears this website's photos of more than a day ago that are not waiting any more (never saved, replaced). */
export async function insertPhoto(
  db: D1Database,
  websiteId: number,
  p: { id: string; small: string; large: string },
  now = Date.now(),
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `DELETE FROM menu_photos WHERE website_id = ?1 AND created_at < ?2 AND NOT EXISTS
           (SELECT 1 FROM menu_drafts d WHERE d.website_id = ?1
             AND instr(d.content, menu_photos.id) > 0 AND instr(d.base, menu_photos.id) = 0)`,
      )
      .bind(websiteId, now - 24 * 60 * 60 * 1000),
    db
      .prepare("INSERT INTO menu_photos (id, website_id, small, large, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(p.id, websiteId, p.small, p.large, now),
  ]);
}

/** Base64 JPEG, or null when it is not (or no longer) waiting here. */
export async function getPhoto(
  db: D1Database,
  websiteId: number,
  id: string,
  size: "small" | "large",
): Promise<string | null> {
  const row = await db
    .prepare(`SELECT ${size} AS data FROM menu_photos WHERE id = ? AND website_id = ?`)
    .bind(id, websiteId)
    .first<{ data: string }>();
  return row?.data ?? null;
}

export async function hasPhoto(db: D1Database, websiteId: number, id: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS found FROM menu_photos WHERE id = ? AND website_id = ?")
    .bind(id, websiteId)
    .first();
  return row !== null;
}

export async function deletePhotos(db: D1Database, websiteId: number, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db
    .prepare(`DELETE FROM menu_photos WHERE website_id = ? AND id IN (SELECT value FROM json_each(?))`)
    .bind(websiteId, JSON.stringify(ids))
    .run();
}

/* ---- Publications ---- */

export type PublicationKind = "menu" | "translations" | "test";
export type PublicationError = "github" | "build" | "no_build" | "not_live";
export type Publication = {
  id: number;
  website_id: number;
  kind: PublicationKind;
  commit_sha: string | null;
  parent_sha: string | null;
  summary: string[];
  status: "building" | "live" | "failed";
  error: PublicationError | null;
  details_url: string | null;
  created_at: number;
  finished_at: number | null;
  /** Who published, as shown to the client. */
  author: string | null;
};

const PUBLICATION = `p.id, p.website_id, p.kind, p.commit_sha, p.parent_sha, p.summary, p.status, p.error,
  p.details_url, p.created_at, p.finished_at,
  CASE WHEN u.is_platform_admin = 1 THEN 'Locabey' ELSE COALESCE(u.name, u.email) END AS author
  FROM menu_publications p LEFT JOIN users u ON u.id = p.user_id`;

const publication = (row: Omit<Publication, "summary"> & { summary: string }): Publication => ({
  ...row,
  summary: JSON.parse(row.summary) as string[],
});
type PublicationRow = Parameters<typeof publication>[0];

/** The latest ones first. `tests` also lists the "Tester la mise en ligne" ones (platform admin only). */
export async function listPublications(
  db: D1Database,
  websiteId: number,
  { limit, tests = false }: { limit: number; tests?: boolean },
): Promise<Publication[]> {
  const { results } = await db
    .prepare(
      `SELECT ${PUBLICATION} WHERE p.website_id = ? AND (p.kind <> 'test' OR ?) ORDER BY p.id DESC LIMIT ?`,
    )
    .bind(websiteId, tests ? 1 : 0, limit)
    .all<PublicationRow>();
  return results.map(publication);
}

export async function getPublication(
  db: D1Database,
  websiteId: number,
  id: number,
): Promise<Publication | null> {
  const row = await db
    .prepare(`SELECT ${PUBLICATION} WHERE p.website_id = ? AND p.id = ?`)
    .bind(websiteId, id)
    .first<PublicationRow>();
  return row && publication(row);
}

export async function insertPublication(
  db: D1Database,
  p: { websiteId: number; kind: PublicationKind; userId: number; summary: string[] },
  now = Date.now(),
): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO menu_publications (website_id, kind, user_id, summary, created_at) VALUES (?, ?, ?, ?, ?)
       RETURNING id`,
    )
    .bind(p.websiteId, p.kind, p.userId, JSON.stringify(p.summary), now)
    .first<{ id: number }>();
  if (!row) throw new Error("Publication not saved");
  return row.id;
}

export async function setCommit(db: D1Database, id: number, commit: string, parent: string): Promise<void> {
  await db
    .prepare("UPDATE menu_publications SET commit_sha = ?, parent_sha = ? WHERE id = ?")
    .bind(commit, parent, id)
    .run();
}

export async function setFailed(
  db: D1Database,
  id: number,
  error: PublicationError,
  detailsUrl: string | null,
  now = Date.now(),
): Promise<void> {
  await db
    .prepare(
      "UPDATE menu_publications SET status = 'failed', error = ?, details_url = ?, finished_at = ? WHERE id = ?",
    )
    .bind(error, detailsUrl, now, id)
    .run();
}

/** The website serves publication `id`: it is online, and so are the ones before it that were still building. */
export async function setLive(
  db: D1Database,
  websiteId: number,
  id: number,
  now = Date.now(),
): Promise<void> {
  await db
    .prepare(
      `UPDATE menu_publications SET status = 'live', error = NULL, finished_at = ?1
       WHERE website_id = ?2 AND ((id = ?3 AND status <> 'live') OR (id < ?3 AND status = 'building'))`,
    )
    .bind(now, websiteId, id)
    .run();
}

/* ---- Platform admin ---- */

export type WebsiteRow = Website & {
  slug: string;
  name: string;
  /** Texts waiting for a translation. */
  untranslated: number;
  /** 1 when the client has changes not published yet. */
  unpublished: number;
  /** The last publication. */
  publication: number | null;
  members: number;
  activated: number;
};

export async function listWebsites(db: D1Database): Promise<WebsiteRow[]> {
  const { results } = await db
    .prepare(
      `SELECT ${WEBSITE.split(", ")
        .map((column) => `w.${column}`)
        .join(", ")},
         c.slug, c.name, COALESCE(d.untranslated, 0) AS untranslated, COALESCE(d.content <> d.base, 0) AS unpublished,
         (SELECT MAX(p.id) FROM menu_publications p WHERE p.website_id = w.id) AS publication,
         (SELECT COUNT(*) FROM client_members m WHERE m.client_id = c.id) AS members,
         (SELECT COUNT(*) FROM client_members m JOIN users u ON u.id = m.user_id
           WHERE m.client_id = c.id AND u.password_hash IS NOT NULL) AS activated
       FROM websites w JOIN clients c ON c.id = w.client_id
       LEFT JOIN menu_drafts d ON d.website_id = w.id
       ORDER BY c.name`,
    )
    .all<WebsiteRow>();
  return results;
}

/** The clients without a website yet, by name. */
export async function clientsWithoutWebsite(db: D1Database): Promise<{ slug: string; name: string }[]> {
  const { results } = await db
    .prepare(
      `SELECT slug, name FROM clients c WHERE NOT EXISTS (SELECT 1 FROM websites w WHERE w.client_id = c.id)
       ORDER BY name`,
    )
    .all<{ slug: string; name: string }>();
  return results;
}

export async function getGithubApp(
  db: D1Database,
): Promise<{ app_id: number; slug: string; private_key_enc: string } | null> {
  return db.prepare("SELECT app_id, slug, private_key_enc FROM github_app WHERE id = 1").first();
}

export async function saveGithubApp(
  db: D1Database,
  app: { id: number; slug: string; privateKeyEnc: string },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO github_app (id, app_id, slug, private_key_enc, created_at) VALUES (1, ?1, ?2, ?3, ?4)
       ON CONFLICT (id) DO UPDATE SET app_id = ?1, slug = ?2, private_key_enc = ?3, created_at = ?4`,
    )
    .bind(app.id, app.slug, app.privateKeyEnc, Date.now())
    .run();
}
