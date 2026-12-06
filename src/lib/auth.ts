import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { hmac, randomToken } from "./crypto";
import { db, sessionSecret } from "./env";
import { getRestaurantBySlug, type Restaurant } from "./repo";

const COOKIE = "resa_session";
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

export type User = { id: number; email: string; name: string | null; is_platform_admin: number };
export type Role = "owner" | "staff" | "admin";

const tokenId = (token: string) => hmac(sessionSecret(), token);

export async function createSession(userId: number): Promise<void> {
  const token = randomToken();
  const now = Date.now();
  await db()
    .prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await tokenId(token), userId, now + SESSION_MS, now)
    .run();
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MS / 1000,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token)
    await db()
      .prepare("DELETE FROM sessions WHERE id = ?")
      .bind(await tokenId(token))
      .run();
  jar.delete(COOKIE);
}

/** The signed-in user, or null. Cached for the duration of a request. */
export const currentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  return db()
    .prepare(
      `SELECT u.id, u.email, u.name, u.is_platform_admin FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
    )
    .bind(await tokenId(token), Date.now())
    .first<User>();
});

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requirePlatformAdmin(): Promise<User> {
  const user = await requireUser();
  if (!user.is_platform_admin) notFound();
  return user;
}

/**
 * The restaurant behind /app/[slug], if the signed-in user may manage it (member or platform admin).
 * Anyone else gets a 404, so the existence of other restaurants is not revealed.
 */
export const requireRestaurant = cache(
  async (slug: string): Promise<{ user: User; restaurant: Restaurant; role: Role }> => {
    const user = await requireUser();
    const restaurant = await getRestaurantBySlug(db(), slug);
    if (!restaurant) notFound();
    if (user.is_platform_admin) return { user, restaurant, role: "admin" };
    const m = await db()
      .prepare("SELECT role FROM memberships WHERE user_id = ? AND restaurant_id = ?")
      .bind(user.id, restaurant.id)
      .first<{ role: "owner" | "staff" }>();
    if (!m) notFound();
    return { user, restaurant, role: m.role };
  },
);

export async function userRestaurants(userId: number): Promise<{ slug: string; name: string }[]> {
  const { results } = await db()
    .prepare(
      `SELECT r.slug, r.name FROM memberships m JOIN restaurants r ON r.id = m.restaurant_id
       WHERE m.user_id = ? ORDER BY r.name`,
    )
    .bind(userId)
    .all<{ slug: string; name: string }>();
  return results;
}

const TOKEN_TTL = { invite: 14 * 24 * 60 * 60 * 1000, reset: 2 * 60 * 60 * 1000 } as const;

/** One-time link token (invitation or password reset). Returns the raw token for the URL. */
export async function createUserToken(userId: number, purpose: "invite" | "reset"): Promise<string> {
  const token = randomToken();
  const now = Date.now();
  // A new link replaces the previous ones: only the latest link sent works.
  await db().batch([
    db().prepare("UPDATE tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL").bind(now, userId),
    db()
      .prepare("INSERT INTO tokens (id, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await tokenId(token), userId, purpose, now + TOKEN_TTL[purpose]),
  ]);
  return token;
}

export async function findUserToken(
  token: string,
): Promise<{ id: string; user_id: number; email: string; purpose: "invite" | "reset" } | null> {
  return db()
    .prepare(
      `SELECT t.id, t.user_id, t.purpose, u.email FROM tokens t JOIN users u ON u.id = t.user_id
       WHERE t.id = ? AND t.used_at IS NULL AND t.expires_at > ?`,
    )
    .bind(await tokenId(token), Date.now())
    .first();
}

export async function markTokenUsed(id: string): Promise<void> {
  await db().prepare("UPDATE tokens SET used_at = ? WHERE id = ?").bind(Date.now(), id).run();
}
