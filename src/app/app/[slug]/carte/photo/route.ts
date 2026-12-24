import { z } from "zod";
import { rateLimit } from "@/core/rate-limit";
import { requireWebsite } from "@/modules/websites/access";
import { GithubError, readFile } from "@/modules/websites/github";
import { isImagePath } from "@/modules/websites/menu";
import { newPhotoId, photoOfPath, photoProblem } from "@/modules/websites/photos";
import { getPhoto, insertPhoto } from "@/modules/websites/repo";

type Props = { params: Promise<{ slug: string }> };

const MIME: Record<string, string> = { png: "image/png", webp: "image/webp", avif: "image/avif" };

const notFound = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/** An image of the menu: waiting in the database, or already in the website's repository. */
export async function GET(request: Request, { params }: Props): Promise<Response> {
  const { ctx, site } = await requireWebsite((await params).slug);
  const path = new URL(request.url).searchParams.get("path") ?? "";
  if (!isImagePath(path)) return notFound();
  const headers = {
    "Content-Type": MIME[path.split(".").at(-1)?.toLowerCase() ?? ""] ?? "image/jpeg",
    "Cache-Control": "private, max-age=86400",
  };
  const added = photoOfPath(path);
  const waiting = added && (await getPhoto(ctx.db, site.id, added.id, added.size));
  if (waiting) return new Response(Buffer.from(waiting, "base64"), { headers });
  if (!ctx.gh || !site.repo) return notFound();
  try {
    return new Response((await readFile(ctx.gh, site.repo, site.branch, path)).body, { headers });
  } catch (e) {
    if (e instanceof GithubError) return notFound();
    throw e;
  }
}

const photoSchema = z.object({ small: z.string(), large: z.string() });

/** Receives a photo resized by the browser (base64), and keeps it until the menu is published. */
export async function POST(request: Request, { params }: Props): Promise<Response> {
  const { ctx, site } = await requireWebsite((await params).slug);
  const refuse = (message: string, status: number) => Response.json({ message }, { status });
  if (!(await rateLimit(ctx.db, `photo:${site.id}`, 60, 60 * 60 * 1000))) {
    return refuse("Trop de photos en une heure : réessayez un peu plus tard.", 429);
  }
  const photo = photoSchema.safeParse(await request.json().catch(() => null));
  const problem = photo.success
    ? (photoProblem(photo.data.small, "small") ?? photoProblem(photo.data.large, "large"))
    : "no photo";
  if (!photo.success || problem) {
    console.warn(`[photo] refused: ${problem}`);
    return refuse("Cette photo n'a pas pu être lue : essayez-en une autre.", 400);
  }
  const id = newPhotoId();
  await insertPhoto(ctx.db, site.id, { id, ...photo.data });
  return Response.json({ id });
}
