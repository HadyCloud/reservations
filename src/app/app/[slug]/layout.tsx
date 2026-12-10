import Link from "next/link";
import type { ReactNode } from "react";
import { NavLink } from "@/components/NavLink";
import { cx } from "@/components/ui";
import { requireRestaurant, userRestaurants } from "@/lib/auth";
import { logoutAction } from "@/lib/auth-actions";
import { db } from "@/lib/env";
import { countPending } from "@/lib/repo";
import { zonedNow } from "@/lib/time";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { restaurant } = await requireRestaurant((await params).slug);
  return { title: restaurant.name };
}

export default async function RestaurantLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { user, restaurant, role } = await requireRestaurant(slug);
  const today = zonedNow(new Date(), restaurant.timezone).date;
  const [pending, others] = await Promise.all([
    countPending(db(), restaurant.id, today),
    role === "admin" ? Promise.resolve([]) : userRestaurants(user.id),
  ]);
  const base = `/app/${slug}`;
  // No "Intégration" here: putting the form on the restaurant's website is done by the platform admin
  // (code on the admin restaurant page).
  const nav = [
    { href: base, label: "Réservations", exact: true },
    { href: `${base}/new`, label: "+ Ajouter" },
    { href: `${base}/settings`, label: "Réglages" },
  ];
  return (
    <div className="min-h-dvh bg-stone-100">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="mr-auto flex items-center gap-2">
            <Link href={base} className="text-lg font-bold tracking-tight text-stone-900">
              {restaurant.name}
            </Link>
            {pending > 0 && (
              <Link
                href={`${base}?f=pending&date=all`}
                className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-amber-950"
              >
                {pending} en attente<span className="sr-only"> : voir les demandes</span>
              </Link>
            )}
          </div>
          <div className="flex items-center gap-3 text-sm text-stone-600">
            {role === "admin" && (
              <Link href="/admin" className="underline underline-offset-4">
                Admin
              </Link>
            )}
            {others.length > 1 && (
              <Link href="/" className="underline underline-offset-4">
                Changer de restaurant
              </Link>
            )}
            <span className="hidden sm:inline" title={user.email}>
              {user.name || user.email}
            </span>
            <form action={logoutAction}>
              <button type="submit" className="underline underline-offset-4">
                Déconnexion
              </button>
            </form>
          </div>
          <nav aria-label="Navigation du restaurant" className="-mx-1 flex w-full gap-1 overflow-x-auto">
            {nav.map((item) => (
              <NavLink key={item.href} href={item.href} exact={item.exact}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className={cx("mx-auto max-w-6xl px-4 py-5 sm:py-8")}>{children}</main>
    </div>
  );
}
