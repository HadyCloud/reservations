import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/core/auth";
import { finishNewApp } from "@/modules/websites/connect";
import { GithubError } from "@/modules/websites/github";

/** GitHub sends the admin back here once the App is created. */
export async function GET(request: Request): Promise<Response> {
  const user = await requirePlatformAdmin();
  const query = new URL(request.url).searchParams;
  let done = false;
  try {
    done = await finishNewApp(user.id, query.get("state") ?? "", query.get("code") ?? "");
  } catch (e) {
    if (!(e instanceof GithubError)) throw e;
    console.error("[github]", e.message);
  }
  redirect(`/admin/sites/github${done ? "" : "?error=1"}`);
}
