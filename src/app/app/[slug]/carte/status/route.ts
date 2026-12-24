import { requireWebsite } from "@/modules/websites/access";
import { refreshPublication } from "@/modules/websites/publish";
import { getPublication } from "@/modules/websites/repo";

/** Where a publication stands (`?id=`), asked by the page that follows it. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { ctx, site } = await requireWebsite((await params).slug);
  const id = Number(new URL(request.url).searchParams.get("id"));
  const publication = await getPublication(ctx.db, site.id, id);
  const status = publication && (await refreshPublication(ctx, publication));
  return Response.json({ status }, { headers: { "Cache-Control": "no-store" } });
}
