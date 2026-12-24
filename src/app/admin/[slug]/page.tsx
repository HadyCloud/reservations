import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/core/auth";

/** Former addresses of the restaurant sheets (/admin/<slug>, /admin/new), kept for bookmarks. */
export default async function FormerRestaurantPage({ params }: { params: Promise<{ slug: string }> }) {
  await requirePlatformAdmin();
  redirect(`/admin/reservations/${(await params).slug}`);
}
