"use server";

import { revalidatePath } from "next/cache";
import { type ActionState, fail, ok } from "@/core/action-state";
import { createUserToken, requirePlatformAdmin } from "@/core/auth";
import { getClientBySlug, getMember, removeMember } from "@/core/clients";
import { db } from "@/core/env";
import { baseUrl } from "@/core/request";
import { isEmail } from "@/core/validation";
import { inviteMember } from "./invite";

/** "Comptes" card, shared by every admin section: the accounts of a client. */

const str = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

export async function addMemberAction(slug: string, _: ActionState, data: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const client = await getClientBySlug(db(), slug);
  if (!client) return fail("Client introuvable.");
  const email = str(data, "email").toLowerCase();
  if (!isEmail(email)) return fail("Email invalide.");
  const role = str(data, "role") === "staff" ? "staff" : "owner";
  const m = await inviteMember(client, { email, name: str(data, "name"), role });
  revalidatePath("/admin", "layout");
  if (!m.link) return ok(`${email} a maintenant accès à ${client.name} (compte déjà activé).`);
  if (m.emailed) return ok(`Invitation envoyée par email à ${email}.`);
  return ok(`Compte créé. Envoyez ce lien d'activation à ${email} (valable 14 jours) :`, m.link);
}

export async function inviteLinkAction(
  slug: string,
  userId: number,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  await requirePlatformAdmin();
  const client = await getClientBySlug(db(), slug);
  if (!client) return fail("Client introuvable.");
  const member = await getMember(db(), client.id, userId);
  if (!member) return fail("Membre introuvable.");
  const link = `${await baseUrl()}/invite/${await createUserToken(userId, member.activated ? "reset" : "invite")}`;
  return ok(
    member.activated
      ? `Lien pour choisir un nouveau mot de passe, pour ${member.email}, valable 2 heures :`
      : `Lien d'activation pour ${member.email}, valable 14 jours (les liens précédents ne marchent plus) :`,
    link,
  );
}

export async function removeMemberAction(
  slug: string,
  userId: number,
  _: ActionState,
  _data: FormData,
): Promise<ActionState> {
  await requirePlatformAdmin();
  const client = await getClientBySlug(db(), slug);
  if (!client) return fail("Client introuvable.");
  await removeMember(db(), client.id, userId);
  revalidatePath("/admin", "layout");
  return ok("Accès retiré.");
}
