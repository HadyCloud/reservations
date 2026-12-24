"use server";

import { redirect } from "next/navigation";
import { type ActionState, fail } from "./action-state";
import { createSession, destroySession, findUserToken, markTokenUsed } from "./auth";
import { hashPassword, verifyPassword } from "./crypto";
import { db, env } from "./env";
import { rateLimit } from "./rate-limit";
import { clientIp } from "./request";
import { passwordSchema } from "./validation";

const str = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

export async function loginAction(_: ActionState, data: FormData): Promise<ActionState> {
  const email = str(data, "email").toLowerCase();
  const password = String(data.get("password") ?? "");
  const database = db();
  const ip = await clientIp();
  if (
    !(await rateLimit(database, `login:${ip}`, 20, 15 * 60 * 1000)) ||
    !(await rateLimit(database, `login:${email}`, 8, 15 * 60 * 1000))
  ) {
    return fail("Trop de tentatives. Réessayez dans 15 minutes.");
  }
  const user = await database
    .prepare("SELECT id, password_hash FROM users WHERE email = ?")
    .bind(email)
    .first<{ id: number; password_hash: string | null }>();
  if (!user || !(await verifyPassword(password, user.password_hash)))
    return fail("Email ou mot de passe incorrect.");
  await createSession(user.id);
  redirect("/");
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/login");
}

/** First platform admin. Needs SETUP_TOKEN (in dev: "dev-setup") and works only while no admin exists. */
export async function setupAction(_: ActionState, data: FormData): Promise<ActionState> {
  const expected = env().SETUP_TOKEN || (process.env.NODE_ENV !== "production" ? "dev-setup" : "");
  if (!expected) return fail("SETUP_TOKEN n'est pas configuré dans Cloudflare.");
  const database = db();
  if (!(await rateLimit(database, `setup:${await clientIp()}`, 10, 60 * 60 * 1000)))
    return fail("Trop de tentatives.");
  if (str(data, "token") !== expected) return fail("Code d'installation incorrect.");
  const existing = await database.prepare("SELECT 1 AS x FROM users WHERE is_platform_admin = 1").first();
  if (existing) return fail("Un compte administrateur existe déjà. Connectez-vous.");
  const email = str(data, "email").toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail("Email invalide.");
  const pw = passwordSchema.safeParse(String(data.get("password") ?? ""));
  if (!pw.success) return fail(`Mot de passe : ${pw.error.issues[0]?.message ?? "invalide"}.`);
  const row = await database
    .prepare(
      `INSERT INTO users (email, name, password_hash, is_platform_admin) VALUES (?, ?, ?, 1)
       ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash, is_platform_admin = 1
       RETURNING id`,
    )
    .bind(email, str(data, "name") || null, await hashPassword(pw.data))
    .first<{ id: number }>();
  if (!row) return fail("Création impossible.");
  await createSession(row.id);
  redirect("/admin");
}

/** Invitation or reset link: choose a password, then sign in. */
export async function setPasswordAction(token: string, _: ActionState, data: FormData): Promise<ActionState> {
  const found = await findUserToken(token);
  if (!found) return fail("Ce lien n'est plus valable. Demandez-en un nouveau.");
  const password = String(data.get("password") ?? "");
  const pw = passwordSchema.safeParse(password);
  if (!pw.success) return fail(`Mot de passe : ${pw.error.issues[0]?.message ?? "invalide"}.`);
  if (password !== String(data.get("confirm") ?? ""))
    return fail("Les deux mots de passe ne correspondent pas.");
  const database = db();
  await database
    .prepare("UPDATE users SET password_hash = ? WHERE id = ?")
    .bind(await hashPassword(pw.data), found.user_id)
    .run();
  await database.prepare("DELETE FROM sessions WHERE user_id = ?").bind(found.user_id).run();
  await markTokenUsed(found.id);
  await createSession(found.user_id);
  redirect("/");
}
