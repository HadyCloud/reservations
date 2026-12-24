import { notFound } from "next/navigation";
import { cache } from "react";
import { type Role, requireClient, type User } from "@/core/auth";
import type { Client } from "@/core/clients";
import { decryptSecret } from "@/core/crypto";
import { db, encryptionKey, env } from "@/core/env";
import { GITHUB_API, type Github } from "./github";
import type { SiteContext } from "./publish";
import { getGithubApp, getWebsiteByClient, type Website } from "./repo";

export const githubApi = () => env().GITHUB_API_URL || GITHUB_API;

/** The platform's GitHub App, or null when it has not been created yet. */
export const github = cache(async (): Promise<Github | null> => {
  const app = await getGithubApp(db());
  if (!app) return null;
  const privateKey = await decryptSecret(app.private_key_enc, encryptionKey());
  return { api: githubApi(), app: { id: app.app_id, slug: app.slug, privateKey } };
});

export async function siteContext(site: Website): Promise<SiteContext> {
  return { db: db(), gh: await github(), site };
}

/**
 * Whether this role may edit the menu of this website: not the "Équipe" accounts, and not the client before the
 * platform admin has opened it.
 */
export const canEditMenu = (site: Website | null, role: Role): site is Website =>
  Boolean(site?.repo) && role !== "staff" && (role === "admin" || site?.menu_open === 1);

/** The website of the client behind /app/[slug]/carte. 404 for anyone who may not edit its menu. */
export const requireWebsite = cache(
  async (
    slug: string,
  ): Promise<{ user: User; client: Client; role: Role; site: Website; ctx: SiteContext }> => {
    const { user, client, role } = await requireClient(slug);
    const site = await getWebsiteByClient(db(), client.id);
    if (!canEditMenu(site, role)) notFound();
    return { user, client, role, site, ctx: await siteContext(site) };
  },
);
