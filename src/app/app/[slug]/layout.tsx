import { ArrowLeftRight, CalendarDays, LogOut, Plus, Settings, Shield } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { logoutAction } from "@/core/auth-actions";
import { APP_VIEWPORT, headerLinkClass, Monogram } from "@/core/components/brand";
import { NavLink } from "@/core/components/NavLink";
import { db } from "@/core/env";
import { zonedNow } from "@/core/time";
import { requireRestaurant, userRestaurants } from "@/modules/reservations/access";
import { countPending } from "@/modules/reservations/repo";

export const viewport = APP_VIEWPORT;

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
    { href: base, label: "Réservations", exact: true, icon: <CalendarDays aria-hidden="true" /> },
    { href: `${base}/new`, label: "Ajouter", icon: <Plus aria-hidden="true" /> },
    { href: `${base}/settings`, label: "Réglages", icon: <Settings aria-hidden="true" /> },
  ];
  return (
    <div className="app-shell">
      <header className="app-header sticky top-0 z-20 shadow-[0_10px_30px_-18px_rgb(0_0_0/0.7)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-3 pb-2.5">
          <div className="mr-auto flex min-w-0 items-center gap-2.5">
            <Link href={base} className="flex min-w-0 items-center gap-2.5 rounded-xl">
              <Monogram name={restaurant.name} />
              <span className="truncate font-display text-xl font-semibold tracking-tight">
                {restaurant.name}
              </span>
            </Link>
            {pending > 0 && (
              <Link
                href={`${base}?f=pending&date=all`}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gold px-2.5 py-0.5 text-xs font-bold text-gold-ink shadow-[0_1px_2px_rgb(0_0_0/0.25)]"
              >
                <span
                  aria-hidden="true"
                  className="size-1.5 animate-pulse rounded-full bg-gold-ink motion-reduce:animate-none"
                />
                {pending} en attente<span className="sr-only"> : voir les demandes</span>
              </Link>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1 text-sm">
            {role === "admin" && (
              <Link href="/admin" className={headerLinkClass}>
                <Shield aria-hidden="true" />
                Admin
              </Link>
            )}
            {others.length > 1 && (
              <Link href="/" className={headerLinkClass}>
                <ArrowLeftRight aria-hidden="true" />
                Changer de restaurant
              </Link>
            )}
            <span className="hidden px-2 text-white/85 sm:inline" title={user.email}>
              {user.name || user.email}
            </span>
            <form action={logoutAction}>
              <button type="submit" className={headerLinkClass}>
                <LogOut aria-hidden="true" />
                Déconnexion
              </button>
            </form>
          </div>
          <nav
            aria-label="Navigation du restaurant"
            className="-mx-1 flex w-full gap-1 overflow-x-auto px-1 pb-0.5"
          >
            {nav.map((item) => (
              <NavLink key={item.href} href={item.href} exact={item.exact} icon={item.icon}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5 sm:py-8">{children}</main>
    </div>
  );
}
