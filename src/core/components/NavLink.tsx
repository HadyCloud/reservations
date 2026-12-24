"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** A tab of the top bar (on the bordeaux header): a light pill when active. */
export function NavLink({
  href,
  exact,
  also = [],
  icon,
  children,
}: {
  href: string;
  /** Active on this address only, not on everything under it. */
  exact?: boolean;
  /** Other addresses that belong to this tab. */
  also?: string[];
  icon?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const active =
    (exact ? pathname === href : pathname.startsWith(href)) || also.some((path) => pathname.startsWith(path));
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? "inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-surface px-3.5 text-sm font-semibold text-brand-ink shadow-[0_1px_2px_rgb(0_0_0/0.25)] [&_svg]:size-4"
          : "inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold text-white/85 transition-colors hover:bg-white/10 hover:text-white [&_svg]:size-4"
      }
    >
      {icon}
      {children}
    </Link>
  );
}
