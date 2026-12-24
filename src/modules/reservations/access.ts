import { notFound } from "next/navigation";
import { cache } from "react";
import { type Role, requireClient, type User } from "@/core/auth";
import { db } from "@/core/env";
import { getRestaurantByClient, type Restaurant } from "./repo";

/** The restaurant of the client behind /app/[slug]. 404 without access, or for a client without bookings. */
export const requireRestaurant = cache(
  async (slug: string): Promise<{ user: User; restaurant: Restaurant; role: Role }> => {
    const { user, client, role } = await requireClient(slug);
    const restaurant = await getRestaurantByClient(db(), client.id);
    if (!restaurant) notFound();
    return { user, restaurant, role };
  },
);
