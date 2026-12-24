import { db } from "@/core/env";
import { baseUrl, clientIp } from "@/core/request";
import { createWebBooking } from "@/modules/reservations/booking";
import { canEmail } from "@/modules/reservations/email";
import { getRestaurantBySlug } from "@/modules/reservations/repo";
import { bookingRequestSchema } from "@/modules/reservations/validation";

const STATUS = { full: 409, slot: 409, group: 422, rate: 429, captcha: 403 } as const;

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const restaurant = await getRestaurantBySlug(db(), slug);
  if (!restaurant?.active) return Response.json({ error: "not_found" }, { status: 404 });

  const body = await request.json().catch(() => null);
  const parsed = bookingRequestSchema.safeParse(body);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "")))];
    return Response.json({ error: "invalid", fields }, { status: 400 });
  }
  const result = await createWebBooking(
    restaurant,
    parsed.data,
    await clientIp(),
    `${await baseUrl()}/app/${restaurant.slug}`,
  );
  if (!result.ok) return Response.json({ error: result.error }, { status: STATUS[result.error] });
  return Response.json(
    { ok: true, status: result.status, emailed: canEmail(restaurant) && Boolean(parsed.data.email) },
    { status: 201 },
  );
}
