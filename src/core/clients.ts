import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";

/** A client of the platform: one establishment, with one or more services. Its space is /app/<slug>. */
export type Client = { id: number; slug: string; name: string };

/** "staff" only has access to the bookings, without the settings. */
export type MemberRole = "owner" | "staff";

export type Member = {
  id: number;
  email: string;
  name: string | null;
  role: MemberRole;
  activated: number;
  last_login: number | null;
};

export async function getClientBySlug(db: D1Database, slug: string): Promise<Client | null> {
  return db.prepare("SELECT id, slug, name FROM clients WHERE slug = ?").bind(slug).first<Client>();
}

/** Statement, to run in the same batch as the client's first service: created together or not at all. */
export function insertClient(db: D1Database, client: { slug: string; name: string }): D1PreparedStatement {
  return db.prepare("INSERT INTO clients (slug, name) VALUES (?, ?)").bind(client.slug, client.name);
}

/** The clients whose space this user can open, by name. */
export async function userClients(db: D1Database, userId: number): Promise<Client[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.slug, c.name FROM client_members m JOIN clients c ON c.id = m.client_id
       WHERE m.user_id = ? ORDER BY c.name`,
    )
    .bind(userId)
    .all<Client>();
  return results;
}

export async function memberRole(
  db: D1Database,
  clientId: number,
  userId: number,
): Promise<MemberRole | null> {
  const row = await db
    .prepare("SELECT role FROM client_members WHERE client_id = ? AND user_id = ?")
    .bind(clientId, userId)
    .first<{ role: MemberRole }>();
  return row?.role ?? null;
}

export async function listMembers(db: D1Database, clientId: number): Promise<Member[]> {
  const { results } = await db
    .prepare(
      `SELECT u.id, u.email, u.name, m.role, (u.password_hash IS NOT NULL) AS activated,
         (SELECT MAX(s.created_at) FROM sessions s WHERE s.user_id = u.id) AS last_login
       FROM client_members m JOIN users u ON u.id = m.user_id
       WHERE m.client_id = ? ORDER BY m.role, u.email`,
    )
    .bind(clientId)
    .all<Member>();
  return results;
}

/** One account of the client, or null when this user has no access to it. */
export async function getMember(
  db: D1Database,
  clientId: number,
  userId: number,
): Promise<{ email: string; activated: boolean } | null> {
  const row = await db
    .prepare(
      `SELECT u.email, (u.password_hash IS NOT NULL) AS activated FROM client_members m JOIN users u ON u.id = m.user_id
       WHERE m.client_id = ? AND m.user_id = ?`,
    )
    .bind(clientId, userId)
    .first<{ email: string; activated: number }>();
  return row && { email: row.email, activated: Boolean(row.activated) };
}

/** Creates the user if needed and gives them access to the client. `activated`: they already have a password. */
export async function addMember(
  db: D1Database,
  clientId: number,
  m: { email: string; name: string; role: MemberRole },
): Promise<{ userId: number; activated: boolean }> {
  const user = await db
    .prepare(
      `INSERT INTO users (email, name) VALUES (?, NULLIF(?, ''))
       ON CONFLICT (email) DO UPDATE SET name = COALESCE(users.name, excluded.name)
       RETURNING id, password_hash`,
    )
    .bind(m.email, m.name)
    .first<{ id: number; password_hash: string | null }>();
  if (!user) throw new Error("User upsert failed");
  await db
    .prepare(
      `INSERT INTO client_members (user_id, client_id, role) VALUES (?, ?, ?)
       ON CONFLICT (user_id, client_id) DO UPDATE SET role = excluded.role`,
    )
    .bind(user.id, clientId, m.role)
    .run();
  return { userId: user.id, activated: Boolean(user.password_hash) };
}

/** Takes the access away. Someone left with no client at all is signed out (platform admins excepted). */
export async function removeMember(db: D1Database, clientId: number, userId: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM client_members WHERE user_id = ? AND client_id = ?").bind(userId, clientId),
    db
      .prepare(
        `DELETE FROM sessions WHERE user_id = ?1 AND NOT EXISTS (SELECT 1 FROM client_members WHERE user_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?1 AND is_platform_admin = 1)`,
      )
      .bind(userId),
  ]);
}
