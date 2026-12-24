"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, fail, ok } from "@/core/action-state";
import type { Role } from "@/core/auth";
import { requireWebsite } from "@/modules/websites/access";
import { type Change, type Choice, revertChange } from "@/modules/websites/changes";
import { removeDish, reorder, saveDish, setHidden } from "@/modules/websites/edit";
import { findItem, type Menu } from "@/modules/websites/menu";
import {
  editDraft,
  MAX_NEW_PHOTOS,
  newPhotos,
  openDraft,
  type Published,
  publishAgain,
  publishMenu,
  restoreVersion,
} from "@/modules/websites/publish";
import { type Draft, hasPhoto } from "@/modules/websites/repo";

/** "Ma carte": every action below changes the draft only, until `publishAction`. */

const str = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const list = (data: FormData, key: string) => data.getAll(key).map(String);

const refresh = (slug: string) => revalidatePath(`/app/${slug}`, "layout");

type Edited = { ok: true; menu: Menu } | { ok: false; message: string };

async function edit(slug: string, change: (draft: Draft, role: Role) => Edited): Promise<Edited> {
  const { ctx, role } = await requireWebsite(slug);
  const result = await editDraft(ctx, (draft) => change(draft, role));
  refresh(slug);
  return result;
}

/** `id`: null for a new dish. */
export async function saveDishAction(
  slug: string,
  id: string | null,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  const { ctx, site } = await requireWebsite(slug);
  const photo = str(data, "photo") || null;
  if (photo && !(await hasPhoto(ctx.db, site.id, photo))) {
    return fail("La photo n'a pas été gardée : ajoutez-la de nouveau.");
  }
  const [labels, prices] = [list(data, "price_label"), list(data, "price")];
  const [froms, names, amounts] = ["addon_from", "addon_name", "addon_price"].map((key) => list(data, key));
  const result = await editDraft(ctx, ({ base, content }) => {
    const saved = saveDish(base, content, id, {
      name: str(data, "name"),
      description: str(data, "description"),
      category: str(data, "category"),
      prices: labels.map((label, i) => ({ label, value: prices[i] ?? "" })),
      addons: (names ?? []).map((name, i) => ({
        from: froms?.[i] ? Number(froms[i]) : null,
        name,
        price: amounts?.[i] ?? "",
      })),
      tags: list(data, "tag"),
      photo,
    });
    if (saved.ok && newPhotos(base, saved.menu).length > MAX_NEW_PHOTOS) {
      const message = `${MAX_NEW_PHOTOS} nouvelles photos attendent déjà : mettez la carte en ligne avant d'en ajouter d'autres.`;
      return { ok: false as const, message };
    }
    return saved;
  });
  if (!result.ok) return fail(result.message);
  refresh(slug);
  redirect(`/app/${slug}/carte#${result.id}`);
}

const HOME_PAGE =
  "Ce plat est mis en avant sur la page d'accueil du site : contactez Locabey pour le retirer.";

export async function hideDishAction(
  slug: string,
  id: string,
  hidden: boolean,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  const result = await edit(slug, ({ content }, role) => {
    const dish = findItem(content, id)?.item;
    if (!dish) return { ok: false, message: "Ce plat n'existe plus." };
    if (hidden && dish.featured && role !== "admin") return { ok: false, message: HOME_PAGE };
    return { ok: true, menu: setHidden(content, id, hidden) };
  });
  if (!result.ok) return fail(result.message);
  return ok(hidden ? "Le plat n'apparaîtra plus sur le site." : "Le plat apparaîtra de nouveau sur le site.");
}

export async function removeDishAction(
  slug: string,
  id: string,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  const result = await edit(slug, ({ content }, role) => {
    if (findItem(content, id)?.item.featured && role !== "admin") return { ok: false, message: HOME_PAGE };
    return { ok: true, menu: removeDish(content, id) };
  });
  if (!result.ok) return fail(result.message);
  redirect(`/app/${slug}/carte`);
}

export async function reorderAction(
  slug: string,
  category: string,
  _: ActionState,
  data: FormData,
): Promise<ActionState> {
  const result = await edit(slug, ({ content }) => {
    const menu = reorder(content, category, list(data, "id"));
    return menu
      ? { ok: true, menu }
      : { ok: false, message: "La carte a changé entre-temps : rechargez la page." };
  });
  if (!result.ok) return fail(result.message);
  redirect(`/app/${slug}/carte#c-${category}`);
}

/** Puts one dish, or the order of a category, back as it is on the website. */
export async function revertAction(
  slug: string,
  change: Pick<Change, "kind" | "id">,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  const result = await edit(slug, ({ base, content }) => ({
    ok: true,
    menu: revertChange(base, content, change),
  }));
  return result.ok ? ok("Changement annulé.") : fail(result.message);
}

export async function discardAction(slug: string, _: ActionState, _data: FormData): Promise<ActionState> {
  const result = await edit(slug, ({ base }) => ({ ok: true, menu: base }));
  if (!result.ok) return fail(result.message);
  redirect(`/app/${slug}/carte`);
}

/** The same dish was changed here and on GitHub: which version to keep, dish by dish. */
export async function settleAction(slug: string, _: ActionState, data: FormData): Promise<ActionState> {
  const { ctx } = await requireWebsite(slug);
  const choices: Record<string, Choice> = {};
  for (const [key, value] of data) {
    if (key.startsWith("dish:") && (value === "mine" || value === "theirs")) choices[key.slice(5)] = value;
  }
  const { conflicts, problem } = await openDraft(ctx, { force: true, choices });
  refresh(slug);
  if (problem) return fail("Le site ne répond pas : réessayez dans quelques minutes.");
  return conflicts.length ? fail("Choisissez une version pour chaque plat.") : ok("C'est noté.");
}

/** The restaurateur cannot do anything about a technical problem: only the platform admin gets its details. */
function failure(result: Extract<Published, { ok: false }>, role: Role): ActionState {
  if (!result.technical || role === "admin") return fail(result.message);
  return fail(
    "La mise en ligne n'a pas marché : votre site montre toujours la carte d'avant. Réessayez dans quelques minutes, et prévenez Locabey si cela continue.",
  );
}

export async function publishAction(slug: string, _: ActionState, data: FormData): Promise<ActionState> {
  const { ctx, user, role } = await requireWebsite(slug);
  const result = await publishMenu(ctx, user.id, {
    seen: str(data, "seen"),
    pricesConfirmed: str(data, "prices_confirmed") === "1",
  });
  refresh(slug);
  if (!result.ok) return failure(result, role);
  redirect(`/app/${slug}/carte`);
}

export async function publishAgainAction(
  slug: string,
  publication: number,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  const { ctx, user, role } = await requireWebsite(slug);
  const result = await publishAgain(ctx, user.id, publication);
  refresh(slug);
  return result.ok ? ok("C'est reparti.") : failure(result, role);
}

/** Loads an older version in the draft, to publish it after checking what changes. */
export async function restoreAction(
  slug: string,
  publication: number,
  before: boolean,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  const { ctx, role } = await requireWebsite(slug);
  const result = await restoreVersion(ctx, publication, before);
  if (!result.ok) {
    return fail(
      role === "admin" ? result.message : "Cette version n'a pas pu être récupérée. Réessayez plus tard.",
    );
  }
  refresh(slug);
  redirect(`/app/${slug}/carte/publish`);
}
