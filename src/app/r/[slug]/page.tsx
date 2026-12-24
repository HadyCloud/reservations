import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { db } from "@/core/env";
import { addDays, zonedNow } from "@/core/time";
import { canEmail } from "@/modules/reservations/email";
import { getRestaurantBySlug } from "@/modules/reservations/repo";
import { firstBookableDate } from "@/modules/reservations/slots";
import { specialDates, specialHoursText, specialOn } from "@/modules/reservations/special";
import { parseTheme, readableOn } from "@/modules/reservations/theme";
import { turnstileSiteKey } from "@/modules/reservations/turnstile";
import { parseLang } from "@/modules/reservations/validation";
import { BookingForm } from "./BookingForm";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await getRestaurantBySlug(db(), (await params).slug);
  return { title: r ? `Réserver chez ${r.name}` : "Réservation" };
}

/** Public booking form: shown inside the restaurant's site (iframe, ?embed=1) or as a direct link. */
export default async function BookingPage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const restaurant = await getRestaurantBySlug(db(), slug);
  if (!restaurant?.active) notFound();

  const lang = parseLang(typeof sp.lang === "string" ? sp.lang : null);
  const theme = parseTheme(sp);
  const embed = sp.embed === "1";
  const now = zonedNow(new Date(), restaurant.timezone);
  const today = now.date;
  const maxDate = addDays(today, restaurant.settings.maxAdvanceDays);
  // The special-night button ("Open Wings") shows once the admin turns it on, dates or not.
  const special = specialOn(restaurant.settings)
    ? await specialDates(db(), restaurant.id, today, maxDate)
    : [];
  const style = {
    "--resa-accent": theme.accent,
    "--resa-accent-fg": readableOn(theme.accent),
    "--resa-bg": theme.bg,
    "--resa-fg": theme.fg,
    "--resa-radius": `${theme.radius}px`,
    ...(theme.font ? { "--resa-font": `"${theme.font}", var(--font-sans)` } : {}),
  } as CSSProperties;

  const form = (
    <BookingForm
      slug={restaurant.slug}
      lang={lang}
      embed={embed}
      restaurant={{
        name: restaurant.name,
        phone: restaurant.reservation_phone,
        email: restaurant.reservation_email,
        maxPartyOnline: restaurant.settings.maxPartyOnline,
        lastSlotBeforeCloseMin: restaurant.settings.lastSlotBeforeCloseMin,
        thankYou: restaurant.settings.thankYou && canEmail(restaurant),
      }}
      today={today}
      initialDate={firstBookableDate(restaurant.hours, restaurant.settings, now)}
      maxDate={maxDate}
      siteKey={turnstileSiteKey()}
      special={
        specialOn(restaurant.settings)
          ? {
              label: restaurant.settings.special.label,
              description: restaurant.settings.special.description,
              hours: specialHoursText(restaurant.settings.special, lang),
              dates: special,
            }
          : null
      }
    />
  );

  return (
    <div lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} style={style} className="resa" data-resa-root>
      {theme.font && (
        <link
          rel="stylesheet"
          precedence="default"
          href={`https://fonts.googleapis.com/css2?family=${encodeURIComponent(theme.font)}:wght@400;600;700&display=swap`}
        />
      )}
      {embed ? (
        <div className="p-1">{form}</div>
      ) : (
        <main className="min-h-dvh px-4 py-8 sm:py-14" style={{ background: "var(--resa-bg)" }}>
          <div className="mx-auto max-w-xl">
            <p
              className="mb-1 text-sm font-semibold uppercase tracking-[0.14em]"
              style={{ color: "var(--resa-muted)" }}
            >
              {restaurant.name}
            </p>
            {form}
          </div>
        </main>
      )}
    </div>
  );
}
