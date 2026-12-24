"use server";

import { type ActionState, ok } from "@/core/action-state";
import { createUserToken } from "@/core/auth";
import { db } from "@/core/env";
import { rateLimit } from "@/core/rate-limit";
import { baseUrl, clientIp } from "@/core/request";
import { sendRestaurantEmail } from "@/modules/reservations/email";
import { inviteEmail } from "@/modules/reservations/emails";
import { getRestaurantById } from "@/modules/reservations/repo";

/**
 * "Mot de passe oublié": the link is emailed through the Brevo account of one of the user's restaurants.
 * The answer is the same whether or not the address exists.
 */
export async function forgotAction(_: ActionState, data: FormData): Promise<ActionState> {
  const email = String(data.get("email") ?? "")
    .trim()
    .toLowerCase();
  const done = ok(
    "Si un compte existe pour cette adresse, un lien vient d'être envoyé. Sinon, demandez un lien à votre administrateur.",
  );
  const database = db();
  if (!(await rateLimit(database, `forgot:${await clientIp()}`, 5, 60 * 60 * 1000))) return done;
  const user = await database
    .prepare("SELECT id FROM users WHERE email = ?")
    .bind(email)
    .first<{ id: number }>();
  if (!user) return done;
  const membership = await database
    .prepare(
      `SELECT r.id FROM client_members m JOIN restaurants r ON r.client_id = m.client_id
       WHERE m.user_id = ? AND r.email_from IS NOT NULL AND r.brevo_key_enc IS NOT NULL LIMIT 1`,
    )
    .bind(user.id)
    .first<{ id: number }>();
  const restaurant = membership ? await getRestaurantById(database, membership.id) : null;
  if (!restaurant) return done;
  const token = await createUserToken(user.id, "reset");
  await sendRestaurantEmail(
    restaurant,
    { email },
    inviteEmail(restaurant.name, `${await baseUrl()}/invite/${token}`, true),
  );
  return done;
}
