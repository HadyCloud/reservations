import { formatDate, formatTime } from "@/core/time";
import type { EmailContent } from "./email";
import { strings } from "./i18n";
import { fullName } from "./names";
import { formatPhone } from "./phone";
import type { Lang } from "./validation";

export function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

type Row = [label: string, value: string];

function layout(opts: {
  lang: string;
  title: string;
  paragraphs: string[];
  rows?: Row[];
  footer?: string;
  cta?: { label: string; url: string };
  /** Small link under the footer ("Ne plus recevoir ces emails"). */
  unsubscribe?: { label: string; url: string };
}): string {
  const dir = opts.lang === "ar" ? "rtl" : "ltr";
  const align = dir === "rtl" ? "right" : "left";
  const rows = (opts.rows ?? [])
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#6b6257;white-space:nowrap;vertical-align:top">${escapeHtml(k)}</td><td style="padding:6px 0;color:#1f1a14;font-weight:600">${escapeHtml(v).replaceAll("\n", "<br>")}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html lang="${opts.lang}" dir="${dir}"><body style="margin:0;background:#f4f1ea;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ea;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;padding:28px;text-align:${align}" dir="${dir}">
<tr><td style="font-size:20px;font-weight:700;color:#1f1a14;padding-bottom:12px">${escapeHtml(opts.title)}</td></tr>
${opts.paragraphs.map((p) => `<tr><td style="font-size:15px;line-height:1.55;color:#3a332b;padding-bottom:10px">${escapeHtml(p)}</td></tr>`).join("")}
${rows ? `<tr><td style="padding:8px 0 4px"><table role="presentation" cellpadding="0" cellspacing="0" style="font-size:15px">${rows}</table></td></tr>` : ""}
${opts.cta ? `<tr><td style="padding:16px 0 4px"><a href="${escapeHtml(opts.cta.url)}" style="display:inline-block;background:#1f1a14;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:10px;font-weight:600;font-size:15px">${escapeHtml(opts.cta.label)}</a></td></tr>` : ""}
${opts.footer ? `<tr><td style="font-size:13px;color:#6b6257;padding-top:16px;border-top:1px solid #eee5d8">${escapeHtml(opts.footer)}</td></tr>` : ""}
</table>
${opts.unsubscribe ? `<p style="font-size:12px;color:#8a8175;margin:14px 0 0"><a href="${escapeHtml(opts.unsubscribe.url)}" style="color:#8a8175">${escapeHtml(opts.unsubscribe.label)}</a></p>` : ""}
</td></tr></table></body></html>`;
}

function textOf(
  title: string,
  paragraphs: string[],
  rows: Row[] = [],
  footer?: string,
  cta?: { label: string; url: string },
): string {
  return [
    title,
    "",
    ...paragraphs,
    "",
    ...rows.map(([k, v]) => `${k} : ${v}`),
    cta ? `\n${cta.label} : ${cta.url}` : "",
    footer ? `\n${footer}` : "",
  ]
    .join("\n")
    .trim();
}

export type BookingInfo = {
  restaurantName: string;
  firstName: string;
  date: string;
  startMin: number;
  partySize: number;
  note?: string | null;
  lang: Lang;
  /** Special night ("Open Wings") the booking belongs to. */
  special?: string | null;
};

export type CustomerEmailKind = "received" | "confirmed" | "declined" | "updated" | "cancelled";

/** Emails to the customer, in their language. */
export function customerEmail(kind: CustomerEmailKind, b: BookingInfo, reason?: string | null): EmailContent {
  const s = strings(b.lang).mail;
  const subject = {
    received: s.receivedSubject,
    confirmed: s.confirmedSubject,
    declined: s.declinedSubject,
    updated: s.updatedSubject,
    cancelled: s.cancelledSubject,
  }[kind](b.restaurantName);
  const intro = {
    received: s.receivedIntro,
    confirmed: s.confirmedIntro,
    declined: s.declinedIntro,
    updated: s.updatedIntro,
    cancelled: s.cancelledIntro,
  }[kind];
  const rows: Row[] = [
    ...(b.special ? [[s.offer, b.special] as Row] : []),
    [s.when, formatDate(b.date, b.lang)],
    [s.at, formatTime(b.startMin, b.lang)],
    [s.guests, String(b.partySize)],
  ];
  if (b.note && (kind === "received" || kind === "confirmed")) rows.push([s.yourNote, b.note]);
  if (reason) rows.push([s.reason, reason]);
  const paragraphs = [s.hello(b.firstName), intro];
  return {
    subject,
    html: layout({ lang: b.lang, title: b.restaurantName, paragraphs, rows, footer: s.contact }),
    text: textOf(b.restaurantName, paragraphs, rows, s.contact),
  };
}

/**
 * Notification to the restaurant (French: the dashboard is in French): a booking confirmed automatically,
 * or a request waiting for an answer.
 */
export function restaurantNewBookingEmail(
  b: BookingInfo & { lastName: string; phone: string | null; email: string },
  url: string,
  confirmed: boolean,
): EmailContent {
  const what = confirmed ? "réservation" : "demande";
  const title = `Nouvelle ${what} : ${fullName(b.firstName, b.lastName)}, ${b.partySize} pers.`;
  const rows: Row[] = [
    ...(b.special ? [["Formule", b.special] as Row] : []),
    ["Date", formatDate(b.date, "fr")],
    ["Heure", formatTime(b.startMin, "fr")],
    ["Personnes", String(b.partySize)],
    ...(b.phone ? [["Téléphone", formatPhone(b.phone)] as Row] : []),
    ["Email", b.email],
  ];
  if (b.note) rows.push(["Note", b.note]);
  const cta = confirmed ? { label: "Voir la réservation", url } : { label: "Accepter ou refuser", url };
  const paragraphs = [
    confirmed
      ? `Une réservation en ligne vient d'être confirmée automatiquement pour ${b.restaurantName}. Le client a reçu sa confirmation par email.`
      : `Une demande de réservation est arrivée pour ${b.restaurantName}.`,
  ];
  return {
    subject: `${b.restaurantName} : nouvelle ${what}, ${formatDate(b.date, "fr", { weekday: "short", day: "numeric", month: "short", year: undefined })} ${formatTime(b.startMin, "fr")}, ${b.partySize} pers.`,
    html: layout({ lang: "fr", title, paragraphs, rows, cta }),
    text: textOf(title, paragraphs, rows, undefined, cta),
  };
}

/**
 * The day after the visit: thanks, and an invitation to leave a Google review. Sent to every customer who came,
 * with nothing offered in return (Google forbids incentivised reviews).
 */
export function thankYouEmail(t: {
  restaurantName: string;
  firstName: string;
  lang: Lang;
  reviewUrl: string | null;
  unsubscribeUrl: string;
}): EmailContent {
  const s = strings(t.lang).mail;
  const paragraphs = [
    s.hello(t.firstName),
    s.thanksIntro,
    ...(t.reviewUrl ? [s.thanksReview] : []),
    s.thanksBye,
  ];
  const cta = t.reviewUrl ? { label: s.thanksCta, url: t.reviewUrl } : undefined;
  const unsubscribe = { label: s.unsubscribe, url: t.unsubscribeUrl };
  return {
    subject: s.thanksSubject(t.restaurantName),
    html: layout({ lang: t.lang, title: t.restaurantName, paragraphs, cta, footer: s.contact, unsubscribe }),
    text: `${textOf(t.restaurantName, paragraphs, [], s.contact, cta)}\n\n${unsubscribe.label} : ${unsubscribe.url}`,
  };
}

export function inviteEmail(restaurantName: string, url: string, reset = false): EmailContent {
  const title = reset ? "Réinitialiser votre mot de passe" : `Votre espace réservations ${restaurantName}`;
  const paragraphs = reset
    ? ["Cliquez sur le bouton pour choisir un nouveau mot de passe. Le lien est valable 2 heures."]
    : [
        `Un espace a été créé pour gérer les réservations de ${restaurantName} : accepter ou refuser les demandes, voir le planning et les fiches clients.`,
        "Cliquez sur le bouton pour choisir votre mot de passe. Le lien est valable 14 jours.",
      ];
  const cta = { label: reset ? "Choisir un nouveau mot de passe" : "Activer mon compte", url };
  return {
    subject: title,
    html: layout({ lang: "fr", title, paragraphs, cta }),
    text: textOf(title, paragraphs, [], undefined, cta),
  };
}

export function testEmail(restaurantName: string): EmailContent {
  const title = `${restaurantName} : email de test`;
  const paragraphs = ["Cet email confirme que l'envoi depuis la plateforme de réservations fonctionne."];
  return { subject: title, html: layout({ lang: "fr", title, paragraphs }), text: textOf(title, paragraphs) };
}

/** Pre-filled SMS / WhatsApp message for the one-tap buttons. */
export function smsText(kind: "confirmed" | "declined" | "cancelled", b: BookingInfo): string {
  const s = strings(b.lang).sms;
  const d = formatDate(b.date, b.lang, { weekday: "long", day: "numeric", month: "long", year: undefined });
  const h = formatTime(b.startMin, b.lang);
  if (kind === "confirmed") return s.confirmed(b.firstName, b.restaurantName, d, h, b.partySize);
  if (kind === "declined") return s.declined(b.firstName, b.restaurantName, d, h);
  return s.cancelled(b.firstName, b.restaurantName, d, h);
}
