import { encryptSecret, hmac, safeEqual } from "@/core/crypto";
import { db, encryptionKey, env, sessionSecret } from "@/core/env";
import { baseUrl } from "@/core/request";
import { githubApi } from "./access";
import { appManifest, createdApp, GITHUB_WEB } from "./github";
import { saveGithubApp } from "./repo";

/** Connection to GitHub: the platform's own GitHub App, created once by the platform admin, in two clicks. */

export const githubWeb = () => env().GITHUB_WEB_URL || GITHUB_WEB;

const HOUR = 60 * 60 * 1000;

/** Ties the return from GitHub to the admin who left for it. */
const sign = (userId: number, until: string) => hmac(sessionSecret(), `github-app:${userId}:${until}`);

/** The form that sends the admin to GitHub with the description of the App. */
export async function newAppForm(userId: number): Promise<{ action: string; manifest: string }> {
  const until = String(Date.now() + HOUR);
  const state = `${until}.${await sign(userId, until)}`;
  return {
    action: `${githubWeb()}/settings/apps/new?state=${state}`,
    manifest: JSON.stringify(appManifest(await baseUrl())),
  };
}

/** Back from GitHub: keeps the App it has just created. False when the request does not come from `newAppForm`. */
export async function finishNewApp(userId: number, state: string, code: string): Promise<boolean> {
  const [until = "", signature = ""] = state.split(".");
  if (!(Number(until) > Date.now()) || !safeEqual(signature, await sign(userId, until))) return false;
  const app = await createdApp(githubApi(), code);
  const privateKeyEnc = await encryptSecret(app.privateKey, encryptionKey());
  await saveGithubApp(db(), { id: app.id, slug: app.slug, privateKeyEnc });
  return true;
}
