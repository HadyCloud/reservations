import type { Viewport } from "next";

/** The platform's look: a golden serving bell (cloche) on a bordeaux square, and the restaurants' monograms. */

const GOLD = "#e3c27a";

/** Browser bar colour on phones, matching the bordeaux top bar (export it as `viewport` from a layout or page). */
export const APP_VIEWPORT: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#5e1a32" },
    { media: "(prefers-color-scheme: dark)", color: "#2a1019" },
  ],
};

/** Ghost link of the bordeaux top bar (Admin, Changer de restaurant, Déconnexion). */
export const headerLinkClass =
  "inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white [&_svg]:size-4 [&_svg]:shrink-0";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="brand-mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9a3557" />
          <stop offset="1" stopColor="#4e1429" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#brand-mark-bg)" />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="15.25"
        fill="none"
        stroke="rgb(255 255 255 / 0.16)"
      />
      <path d="M17 40.5a15 15 0 0 1 30 0Z" fill={GOLD} />
      <path d="M13.5 45h37" stroke={GOLD} strokeWidth="3.5" strokeLinecap="round" />
      <path d="M32 25.5v-3" stroke={GOLD} strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="32" cy="20" r="3" fill={GOLD} />
    </svg>
  );
}

/** First letter of the restaurant's name: gold on the bordeaux top bar, bordeaux on a card. */
export function Monogram({ name, tone = "header" }: { name: string; tone?: "header" | "card" }) {
  const initial = Array.from(name.trim())[0]?.toLocaleUpperCase("fr") ?? "·";
  return (
    <span
      aria-hidden="true"
      className={
        tone === "header"
          ? "grid size-9 shrink-0 place-items-center rounded-xl bg-white/12 font-display text-lg font-semibold text-gold ring-1 ring-white/20 ring-inset"
          : "grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-soft font-display text-xl font-semibold text-brand-ink"
      }
    >
      {initial}
    </span>
  );
}
