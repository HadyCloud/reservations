"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function NavLink({ href, exact, children }: { href: string; exact?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const active = exact
    ? pathname === href ||
      pathname.startsWith(`${href}/reservations`) ||
      pathname.startsWith(`${href}/customers`)
    : pathname.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? "whitespace-nowrap rounded-lg bg-stone-900 px-3 py-1.5 text-sm font-semibold text-white"
          : "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold text-stone-700 hover:bg-stone-100"
      }
    >
      {children}
    </Link>
  );
}
