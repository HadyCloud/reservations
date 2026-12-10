import type { ReactNode } from "react";
import { BrandMark } from "./brand";

/** Sign-in, set-up, invitation, password and "choose a restaurant" pages: a card on the bordeaux backdrop. */
export function AuthShell({
  title,
  children,
  footer,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="app-shell auth-backdrop grid place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center gap-3 text-white">
          <BrandMark className="size-14 drop-shadow-[0_12px_24px_rgb(0_0_0/0.35)]" />
          <p className="font-display text-2xl font-semibold tracking-tight">Réservations</p>
        </div>
        <div className="auth-card rounded-[1.75rem] border border-white/10 bg-surface p-6 shadow-pop sm:p-7">
          <h1 className="mb-5 font-display text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          {children}
        </div>
        {footer && <div className="mt-5 text-center text-sm text-white/90">{footer}</div>}
      </div>
    </main>
  );
}
