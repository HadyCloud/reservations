import { availability } from "@/lib/booking";
import { db } from "@/lib/env";
import { getRestaurantBySlug } from "@/lib/repo";
import { isDate } from "@/lib/time";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(request.url);
  const date = url.searchParams.get("date") ?? "";
  const party = Number(url.searchParams.get("party") ?? "2");
  if (!isDate(date) || !Number.isInteger(party) || party < 1 || party > 100) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  const restaurant = await getRestaurantBySlug(db(), slug);
  if (!restaurant?.active) return Response.json({ error: "not_found" }, { status: 404 });
  const special = url.searchParams.get("special") === "1";
  return Response.json(await availability(restaurant, date, party, special), {
    headers: { "Cache-Control": "no-store" },
  });
}
