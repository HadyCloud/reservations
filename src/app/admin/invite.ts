import { createUserToken } from "@/core/auth";
import { addMember, type Client, type MemberRole } from "@/core/clients";
import { db } from "@/core/env";
import { baseUrl } from "@/core/request";
import { canEmail, sendRestaurantEmail } from "@/modules/reservations/email";
import { inviteEmail } from "@/modules/reservations/emails";
import { getRestaurantByClient } from "@/modules/reservations/repo";

/**
 * Gives someone access to a client's space. A user without a password gets an activation link, emailed through
 * the Brevo account of the client's restaurant when there is one, otherwise returned to show the admin.
 * Not a server action: the caller checks that the signed-in user is a platform admin.
 */
export async function inviteMember(
  client: Client,
  m: { email: string; name: string; role: MemberRole },
): Promise<{ link: string | null; emailed: boolean }> {
  const database = db();
  const { userId, activated } = await addMember(database, client.id, m);
  if (activated) return { link: null, emailed: false };
  const link = `${await baseUrl()}/invite/${await createUserToken(userId, "invite")}`;
  const restaurant = await getRestaurantByClient(database, client.id);
  const emailed =
    restaurant && canEmail(restaurant)
      ? (await sendRestaurantEmail(restaurant, m, inviteEmail(client.name, link))).ok
      : false;
  return { link, emailed };
}
