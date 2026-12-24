import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/core/auth";
import { logoutAction } from "@/core/auth-actions";
import { userClients } from "@/core/clients";
import { AuthShell } from "@/core/components/AuthShell";
import { APP_VIEWPORT } from "@/core/components/brand";
import { buttonClass } from "@/core/components/ui";
import { db } from "@/core/env";

export const viewport = APP_VIEWPORT;

/** Entry point: platform admins go to /admin, restaurateurs to the space of their restaurant. */
export default async function Home() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.is_platform_admin) redirect("/admin");
  const restaurants = await userClients(db(), user.id);
  if (restaurants.length === 1 && restaurants[0]) redirect(`/app/${restaurants[0].slug}`);
  return (
    <AuthShell title={restaurants.length ? "Choisir un restaurant" : "Aucun restaurant"}>
      {restaurants.length ? (
        <ul className="space-y-2">
          {restaurants.map((r) => (
            <li key={r.slug}>
              <Link href={`/app/${r.slug}`} className={buttonClass("secondary", "w-full justify-between")}>
                {r.name}
                <ArrowRight aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">
          Votre compte n&apos;est rattaché à aucun restaurant. Contactez votre administrateur.
        </p>
      )}
      <form action={logoutAction} className="mt-4">
        <button type="submit" className="text-sm text-muted underline underline-offset-4">
          Se déconnecter
        </button>
      </form>
    </AuthShell>
  );
}
