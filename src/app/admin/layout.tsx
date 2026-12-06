import Link from "next/link";
import type { ReactNode } from "react";
import { NavLink } from "@/components/NavLink";
import { requirePlatformAdmin } from "@/lib/auth";
import { logoutAction } from "@/lib/auth-actions";

export const metadata = { title: { default: "Admin", template: "%s · Admin" } };

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requirePlatformAdmin();
  return (
    <div className="min-h-dvh bg-stone-100">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link href="/admin" className="mr-auto text-lg font-bold tracking-tight text-stone-900">
            Réservations <span className="font-normal text-stone-500">· Admin</span>
          </Link>
          <div className="flex items-center gap-3 text-sm text-stone-600">
            <span className="hidden sm:inline">{user.name || user.email}</span>
            <form action={logoutAction}>
              <button type="submit" className="underline underline-offset-4">
                Déconnexion
              </button>
            </form>
          </div>
          <nav aria-label="Navigation admin" className="-mx-1 flex w-full gap-1 overflow-x-auto">
            <NavLink href="/admin" exact>
              Restaurants
            </NavLink>
            <NavLink href="/admin/new">+ Nouveau restaurant</NavLink>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5 sm:py-8">{children}</main>
    </div>
  );
}
