import { cache } from "react";
import { requireClient } from "@/core/auth";
import { db } from "@/core/env";
import { getRestaurantByClient } from "@/modules/reservations/repo";
import { canEditMenu } from "@/modules/websites/access";
import { getWebsiteByClient } from "@/modules/websites/repo";

/** The client's space, with the services this account can open there: its bookings and its menu. */
export const clientServices = cache(async (slug: string) => {
  const access = await requireClient(slug);
  const [restaurant, site] = await Promise.all([
    getRestaurantByClient(db(), access.client.id),
    getWebsiteByClient(db(), access.client.id),
  ]);
  return { ...access, restaurant, menu: canEditMenu(site, access.role) };
});
