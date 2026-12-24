import { notFound } from "next/navigation";
import { cache } from "react";
import { type Role, requireUser, type User } from "@/core/auth";
import { db } from "@/core/env";
import { getRestaurantBySlug, type Restaurant } from "./repo";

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
