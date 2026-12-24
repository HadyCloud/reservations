"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, fail, ok } from "@/core/action-state";
import { requirePlatformAdmin } from "@/core/auth";
import { getClientBySlug, insertClient } from "@/core/clients";
import { db } from "@/core/env";
import { isEmail, originOf } from "@/core/validation";
import { getRestaurantByClient } from "@/modules/reservations/repo";
import { siteContext } from "@/modules/websites/access";
import type { TextKind } from "@/modules/websites/menu";
import { openDraft, publishTest, publishTranslations } from "@/modules/websites/publish";
import { getWebsiteByClient, insertWebsite, updateWebsite, type Website } from "@/modules/websites/repo";
import { inviteMember } from "../invite";
import { clientFor } from "../new-client";

const str = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const list = (data: FormData, key: string) => data.getAll(key).map(String);

type Details = { publicUrl: string; repo: string | null; branch: string };

function parseDetails(data: FormData): { ok: true; d: Details } | { ok: false; state: ActionState } {
  const refuse = (message: string) => ({ ok: false as const, state: fail(message) });
  const publicUrl = originOf(str(data, "public_url"));
  if (!publicUrl) return refuse("Adresse du site invalide (ex. https://www.restaurant.fr).");
  const repo = str(data, "repo");
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) return refuse("Repo GitHub invalide.");
  const branch = str(data, "branch") || "main";
  if (!/^[\w./-]{1,100}$/.test(branch)) return refuse("Nom de branche invalide.");
  return { ok: true, d: { publicUrl, repo: repo || null, branch } };
}

export async function createSiteAction(_: ActionState, data: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const p = parseDetails(data);
  if (!p.ok) return p.state;
  const name = str(data, "name");
  const target = await clientFor({ existing: str(data, "client"), slug: str(data, "slug"), name });
  if (!target.ok) return fail(target.message);
  if (!target.client && !name) return fail("Le nom est obligatoire.");
  const database = db();
  const { slug } = target;
  if (target.client && (await getWebsiteByClient(database, target.client.id))) {
    return fail(`${target.client.name} a déjà un site.`);
  }
  const ownerEmail = str(data, "owner_email").toLowerCase();
  if (ownerEmail && !isEmail(ownerEmail)) return fail("Email du restaurateur invalide.");
  await database.batch([
    ...(target.client ? [] : [insertClient(database, { slug, name })]),
    insertWebsite(database, slug, { ...p.d, menuOpen: false }),
  ]);
  revalidatePath("/admin", "layout");
  const client = await getClientBySlug(database, slug);
  if (!client || !ownerEmail) redirect(`/admin/sites/${slug}?created=1`);
  const member = await inviteMember(client, {
    email: ownerEmail,
    name: str(data, "owner_name"),
    role: "owner",
  });
  // The activation link is never put in a URL: the admin generates it on the next page.
  redirect(
    `/admin/sites/${slug}?created=1&invite=${member.emailed ? "sent" : member.link ? "manual" : "existing"}`,
  );
}

async function websiteOf(slug: string): Promise<{ site: Website; clientId: number } | null> {
  const client = await getClientBySlug(db(), slug);
  const site = client && (await getWebsiteByClient(db(), client.id));
  return site && { site, clientId: client.id };
}

export async function updateSiteAction(slug: string, _: ActionState, data: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const database = db();
  const found = await websiteOf(slug);
  if (!found) return fail("Site introuvable.");
  const p = parseDetails(data);
  if (!p.ok) return p.state;
  // Without bookings, the client is renamed here (otherwise on the sheet of the restaurant).
  const name = str(data, "name");
  if (name && !(await getRestaurantByClient(database, found.clientId))) {
    await database.prepare("UPDATE clients SET name = ? WHERE id = ?").bind(name, found.clientId).run();
  }
  await updateWebsite(database, found.site, { ...p.d, menuOpen: false });
  let problem: string | null = null;
  if (str(data, "menu_open") === "1") {
    // The client gets the tab only once the menu can be read.
    const saved = { ...found.site, public_url: p.d.publicUrl, repo: p.d.repo, branch: p.d.branch };
    problem = (await openDraft(await siteContext(saved), { force: true })).problem;
    if (!problem) await updateWebsite(database, saved, { ...p.d, menuOpen: true });
  }
  revalidatePath("/admin", "layout");
  revalidatePath(`/app/${slug}`, "layout");
  if (problem) return fail(`Site enregistré, mais « Ma carte » reste fermée au client. ${problem}`);
  return ok("Site enregistré.");
}

export async function testPublicationAction(
  slug: string,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const found = await websiteOf(slug);
  if (!found) return fail("Site introuvable.");
  const result = await publishTest(await siteContext(found.site), user.id);
  revalidatePath("/admin", "layout");
  return result.ok ? ok("Commit envoyé : le résultat s'affiche dans la liste.") : fail(result.message);
}

export async function publishTranslationsAction(
  slug: string,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  const user = await requirePlatformAdmin();
  const found = await websiteOf(slug);
  if (!found) return fail("Site introuvable.");
  const [kinds, texts, languages] = ["kind", "fr", "lang"].map((key) => list(data, key));
  const translations = list(data, "value").flatMap((typed, i) => {
    const value = typed.replace(/\s+/g, " ").trim();
    const [kind, fr, lang] = [kinds?.[i], texts?.[i], languages?.[i]];
    return value && kind && fr && lang ? [{ kind: kind as TextKind, fr, lang, value }] : [];
  });
  if (!translations.length) return fail("Remplissez au moins une traduction.");
  const result = await publishTranslations(await siteContext(found.site), user.id, translations);
  revalidatePath("/admin", "layout");
  revalidatePath(`/app/${slug}`, "layout");
  if (!result.ok) return fail(result.message);
  redirect(`/admin/sites/${slug}`);
}
