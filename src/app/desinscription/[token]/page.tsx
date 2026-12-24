import { redirect } from "next/navigation";
import { buttonClass } from "@/core/components/ui";
import { db, sessionSecret } from "@/core/env";
import { verifyUnsubscribeToken } from "@/modules/reservations/followup";
import { strings } from "@/modules/reservations/i18n";
import type { Lang } from "@/modules/reservations/validation";

export const metadata = { title: "Désinscription", robots: { index: false, follow: false } };

type Props = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ lang?: string; done?: string }>;
};

/** "exemple" is the link of the sample email sent from the admin: it changes nothing. */
const EXAMPLE = "exemple";

const asLang = (v?: string): Lang => (v === "en" || v === "ar" ? v : "fr");

/**
 * Confirmed with a button (POST): mail scanners that open every link must not unsubscribe anyone.
 * Only the thank-you emails stop; booking confirmations still go out.
 */
async function unsubscribe(token: string, lang: Lang) {
  "use server";
  if (token !== EXAMPLE) {
    const id = await verifyUnsubscribeToken(sessionSecret(), token);
    if (id !== null) await db().prepare("UPDATE customers SET email_opt_out = 1 WHERE id = ?").bind(id).run();
  }
  redirect(`/desinscription/${token}?lang=${lang}&done=1`);
}

export default async function UnsubscribePage({ params, searchParams }: Props) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const lang = asLang(sp.lang);
  const s = strings(lang).unsubscribePage;
  const id = token === EXAMPLE ? null : await verifyUnsubscribeToken(sessionSecret(), token);
  const valid = token === EXAMPLE || id !== null;
  const restaurant =
    id === null
      ? null
      : await db()
          .prepare(
            "SELECT r.name FROM customers c JOIN restaurants r ON r.id = c.restaurant_id WHERE c.id = ?",
          )
          .bind(id)
          .first<{ name: string }>();
  return (
    <main
      lang={lang}
      dir={lang === "ar" ? "rtl" : "ltr"}
      className="app-shell grid place-items-center px-4 py-10"
    >
      <div className="w-full max-w-sm rounded-[1.75rem] border border-line bg-surface p-7 text-center shadow-card">
        {restaurant && (
          <p className="mb-3 text-sm font-semibold uppercase tracking-[0.16em] text-muted">
            {restaurant.name}
          </p>
        )}
        {!valid ? (
          <p className="text-ink-2">{s.invalid}</p>
        ) : sp.done ? (
          <p className="text-lg font-semibold text-ink" role="status">
            {s.done}
          </p>
        ) : (
          <>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">{s.title}</h1>
            <p className="mt-2 text-sm text-muted">{s.text}</p>
            <form action={unsubscribe.bind(null, token, lang)} className="mt-5">
              <button type="submit" className={buttonClass("primary")}>
                {s.confirm}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
