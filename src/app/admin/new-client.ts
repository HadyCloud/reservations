import { type Client, getClientBySlug } from "@/core/clients";
import { db } from "@/core/env";
import { slugify } from "@/core/validation";

/** Pages of the admin that share their address with the clients' sheets. */
const RESERVED = ["new", "github"];

export type NewService = { ok: true; slug: string; client: Client | null } | { ok: false; message: string };

/**
 * Who gets a new service: an existing client (`existing`, its slug), or a new one named after `name`.
 * Not a server action: the caller checks that the signed-in user is a platform admin.
 */
export async function clientFor(p: { existing: string; slug: string; name: string }): Promise<NewService> {
  if (p.existing) {
    const client = await getClientBySlug(db(), p.existing);
    return client ? { ok: true, slug: client.slug, client } : { ok: false, message: "Client introuvable." };
  }
  const slug = slugify(p.slug || p.name);
  if (!slug) return { ok: false, message: "Identifiant invalide." };
  if (RESERVED.includes(slug) || (await getClientBySlug(db(), slug))) {
    return { ok: false, message: `L'identifiant « ${slug} » est déjà pris : choisissez-en un autre.` };
  }
  return { ok: true, slug, client: null };
}
