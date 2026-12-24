import { CalendarDays, LogOut, Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { requirePlatformAdmin } from "@/core/auth";
import { logoutAction } from "@/core/auth-actions";
import { APP_VIEWPORT, BrandMark, headerLinkClass } from "@/core/components/brand";
import { NavLink } from "@/core/components/NavLink";

export const metadata = { title: { default: "Admin", template: "%s · Admin" } };
export const viewport = APP_VIEWPORT;

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requirePlatformAdmin();
  return (
    <div className="app-shell">
      <header className="app-header sticky top-0 z-20 shadow-[0_10px_30px_-18px_rgb(0_0_0/0.7)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-3 pb-2.5">
          <Link href="/admin" className="mr-auto flex items-center gap-2.5 rounded-xl">
            <BrandMark className="size-9 shrink-0" />
            <span className="font-display text-xl font-semibold tracking-tight">
              Locabey <span className="font-normal text-white/75">· Admin</span>
            </span>
          </Link>
          <div className="flex items-center gap-1 text-sm">
            <span className="hidden px-2 text-white/85 sm:inline">{user.name || user.email}</span>
            <form action={logoutAction}>
              <button type="submit" className={headerLinkClass}>
                <LogOut aria-hidden="true" />
                Déconnexion
              </button>
            </form>
          </div>
          <nav aria-label="Navigation admin" className="-mx-1 flex w-full gap-1 overflow-x-auto px-1 pb-0.5">
            <NavLink href="/admin/reservations" exact icon={<CalendarDays aria-hidden="true" />}>
              Réservations
            </NavLink>
            <NavLink href="/admin/reservations/new" icon={<Plus aria-hidden="true" />}>
              Nouveau restaurant
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-5 sm:py-8">{children}</main>
    </div>
  );
}
