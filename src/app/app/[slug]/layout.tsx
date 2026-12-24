import { ArrowLeftRight, CalendarDays, LogOut, Plus, Settings, Shield, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireClient } from "@/core/auth";
import { logoutAction } from "@/core/auth-actions";
import { userClients } from "@/core/clients";
import { APP_VIEWPORT, headerLinkClass, Monogram } from "@/core/components/brand";
import { NavLink } from "@/core/components/NavLink";
import { cx } from "@/core/components/ui";
import { db } from "@/core/env";
import { zonedNow } from "@/core/time";
import { countPending } from "@/modules/reservations/repo";
import { clientServices } from "./services";

export const viewport = APP_VIEWPORT;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { client } = await requireClient((await params).slug);
  return { title: client.name };
}

/** The client's space: one account, with the tabs of the services the client has. */
export default async function ClientLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { user, client, role, restaurant, menu } = await clientServices(slug);
  const others = role === "admin" ? [] : await userClients(db(), user.id);
  const pending = restaurant
    ? await countPending(db(), restaurant.id, zonedNow(new Date(), restaurant.timezone).date)
    : 0;
  const base = `/app/${slug}`;
  // No "Intégration" here: putting the form on the restaurant's website is done by the platform admin
  // (code on the admin restaurant page).
  const nav = [
    restaurant && {
      href: base,
      label: "Réservations",
      exact: true,
      also: [`${base}/reservations`, `${base}/customers`],
      icon: <CalendarDays aria-hidden="true" />,
    },
    restaurant && { href: `${base}/new`, label: "Ajouter", icon: <Plus aria-hidden="true" /> },
    menu && { href: `${base}/carte`, label: "Ma carte", icon: <UtensilsCrossed aria-hidden="true" /> },
    restaurant && { href: `${base}/settings`, label: "Réglages", icon: <Settings aria-hidden="true" /> },
  ].filter((tab) => tab !== null && tab !== false);
  return (
    <div className="app-shell">
      <header className="app-header sticky top-0 z-20 shadow-[0_10px_30px_-18px_rgb(0_0_0/0.7)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-3 pb-2.5">
          <div className="mr-auto flex min-w-0 items-center gap-2.5">
            <Link href={base} className="flex min-w-0 items-center gap-2.5 rounded-xl">
              <Monogram name={client.name} />
              <span className="truncate font-display text-xl font-semibold tracking-tight">
                {client.name}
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
            className={cx(
              "-mx-1 flex w-full gap-1 overflow-x-auto px-1 pb-0.5",
              // All the tabs fit on a phone without scrolling.
              nav.length > 3 && "max-sm:gap-0 max-sm:[&_a]:px-2 max-sm:[&_svg]:hidden",
            )}
          >
            {nav.map(({ label, ...link }) => (
              <NavLink key={link.href} {...link}>
                {label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5 sm:py-8">{children}</main>
    </div>
  );
}
