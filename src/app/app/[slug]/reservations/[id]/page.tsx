import {
  ChevronLeft,
  History,
  Mail,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  StickyNote,
} from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Badge, buttonClass, Card, cx, Notice } from "@/core/components/ui";
import { db } from "@/core/env";
import { formatDate, formatTime, formatTimestamp, fromMinutes, zonedNow } from "@/core/time";
import { requireRestaurant } from "@/modules/reservations/access";
import { canEmail } from "@/modules/reservations/email";
import { smsText } from "@/modules/reservations/emails";
import { formatPhone, phoneDigits } from "@/modules/reservations/phone";
import { getReservation } from "@/modules/reservations/repo";
import { displayStatus, hasEnded, STATUS_LABELS } from "@/modules/reservations/status";
import { type Lang, parseLang } from "@/modules/reservations/validation";
import { changeStatusAction, updateReservationAction } from "../../actions";
import { BookingFields } from "../../BookingFields";
import { PendingButtons, StatusButton } from "../../StatusButtons";

type Props = {
  params: Promise<{ slug: string; id: string }>;
  searchParams: Promise<{ edit?: string; created?: string; saved?: string }>;
};

const ACTION_LABELS: Record<string, string> = {
  created: "Demande créée",
  booked: "Réservée en ligne (confirmée automatiquement)",
  accept: "Acceptée",
  decline: "Refusée",
  cancel: "Annulée",
  no_show: "Marquée no-show",
  arrived: "Marquée comme venue",
  restore: "Remise en attente",
  updated: "Modifiée",
  email_sent: "Email envoyé au client",
  email_failed: "Échec d'envoi de l'email",
  thanked: "Client remercié par email",
};

export default async function ReservationPage({ params, searchParams }: Props) {
  const [{ slug, id: idParam }, sp] = await Promise.all([params, searchParams]);
  const { restaurant } = await requireRestaurant(slug);
  const id = Number(idParam);
  if (!Number.isInteger(id)) notFound();
  const database = db();
  const r = await getReservation(database, restaurant.id, id);
  if (!r) notFound();

  const now = zonedNow(new Date(), restaurant.timezone);
  const status = displayStatus(r, now);
  const [{ results: events }, visits] = await Promise.all([
    database
      .prepare(
        `SELECT e.action, e.detail, e.created_at, u.name, u.email FROM reservation_events e
         LEFT JOIN users u ON u.id = e.user_id WHERE e.reservation_id = ? ORDER BY e.id DESC`,
      )
      .bind(r.id)
      .all<{
        action: string;
        detail: string | null;
        created_at: string;
        name: string | null;
        email: string | null;
      }>(),
    database
      .prepare(
        `SELECT COUNT(*) AS n FROM reservations WHERE restaurant_id = ? AND customer_id = ? AND status = 'confirmed'
         AND (date < ? OR (date = ? AND start_min + duration_min <= ?))`,
      )
      .bind(restaurant.id, r.customer_id, now.date, now.date, now.minutes)
      .first<{ n: number }>(),
  ]);

  const action = changeStatusAction.bind(null, slug, r.id);
  const lang = parseLang(r.lang) as Lang;
  const info = {
    restaurantName: restaurant.name,
    firstName: r.first_name,
    date: r.date,
    startMin: r.start_min,
    partySize: r.party_size,
    lang,
  };
  const smsKind =
    r.status === "confirmed"
      ? "confirmed"
      : r.status === "declined"
        ? "declined"
        : r.status === "cancelled"
          ? "cancelled"
          : null;
  const sms = smsKind ? smsText(smsKind, info) : null;
  const emailOn = canEmail(restaurant);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link
        href={`/app/${slug}?date=${r.date}`}
        className="inline-flex items-center gap-1 text-sm font-medium text-muted underline-offset-4 hover:text-ink hover:underline"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        {formatDate(r.date, "fr", { year: undefined })}
      </Link>
      {sp.created && <Notice tone="ok">Réservation enregistrée.</Notice>}
      {sp.saved && <Notice tone="ok">{sp.saved}</Notice>}

      <Card className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-3xl">
              {r.first_name} {r.last_name}
            </h1>
            <p className="mt-1 text-lg text-ink first-letter:uppercase">
              {formatDate(r.date, "fr")} à <strong>{formatTime(r.start_min, "fr")}</strong> ·{" "}
              <strong>{r.party_size}</strong> personne{r.party_size > 1 ? "s" : ""}
            </p>
            <p className="mt-1 text-sm text-muted">
              Table gardée jusqu&apos;à {formatTime(r.start_min + r.duration_min, "fr")} ·{" "}
              {r.source === "phone" ? "Prise par le restaurant" : "Demande en ligne"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {r.special && <Badge tone="special">{r.special}</Badge>}
            <Badge tone={status}>{STATUS_LABELS[status]}</Badge>
          </div>
        </div>

        {r.note && (
          <div className="rounded-xl border border-warn-line bg-warn-soft p-3 text-ink">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-warn-ink">
              <StickyNote aria-hidden="true" className="size-3.5" />
              Note du client
            </p>
            <p className="mt-1 whitespace-pre-line">{r.note}</p>
          </div>
        )}
        {r.decline_reason && (
          <p className="text-sm text-muted">
            Message envoyé au client : <em>« {r.decline_reason} »</em>
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {r.phone && (
            <a href={`tel:${r.phone}`} className={buttonClass("secondary", "justify-start")}>
              <Phone aria-hidden="true" />
              <span className="tabular-nums">{formatPhone(r.phone)}</span>
            </a>
          )}
          {r.email ? (
            <a href={`mailto:${r.email}`} className={buttonClass("secondary", "justify-start truncate")}>
              <Mail aria-hidden="true" />
              <span className="truncate">{r.email}</span>
            </a>
          ) : (
            <span className="flex items-center text-sm text-muted">Pas d&apos;email</span>
          )}
        </div>
        <p className="text-sm text-muted">
          <Link
            href={`/app/${slug}/customers/${r.customer_id}`}
            className="font-semibold text-brand-ink underline underline-offset-4"
          >
            Fiche client
          </Link>
          {" · "}
          {visits?.n ? `${visits.n} visite${visits.n > 1 ? "s" : ""}` : "Première visite"}
          {r.internal_note && <span> · Note interne : « {r.internal_note} »</span>}
        </p>

        <div className="border-t border-line pt-4">
          {r.status === "pending" && (
            <>
              <PendingButtons action={action} />
              <p className="mt-2 text-xs text-muted">
                {r.email && emailOn
                  ? "Le client reçoit automatiquement un email."
                  : r.phone
                    ? "Pensez à prévenir le client par SMS ou WhatsApp après votre réponse."
                    : "Le client n'a pas laissé de numéro : écrivez-lui par email."}
              </p>
            </>
          )}
          {r.status === "confirmed" && (
            <div className="flex flex-wrap items-start gap-2">
              <Link href="?edit=1" className={buttonClass("secondary")}>
                <Pencil aria-hidden="true" />
                Modifier
              </Link>
              {hasEnded(r, now) || (r.date === now.date && r.start_min <= now.minutes) ? (
                <StatusButton
                  action={action}
                  intent="no_show"
                  label="No-show"
                  confirm="Marquer ce client comme absent ?"
                />
              ) : null}
              <StatusButton
                action={action}
                intent="cancel"
                label="Annuler la réservation"
                variant="danger"
                withReason
              />
            </div>
          )}
          {r.status === "no_show" && (
            <StatusButton action={action} intent="arrived" label="Finalement venu" />
          )}
          {(r.status === "declined" || r.status === "cancelled") && (
            <StatusButton
              action={action}
              intent="restore"
              label="Remettre en attente"
              confirm="Remettre cette réservation en attente ?"
            />
          )}
        </div>

        {sms && r.phone && (
          <div className="rounded-xl border border-line bg-surface-2 p-3">
            <p className="text-sm font-semibold text-ink">
              Prévenir le client (gratuit, depuis votre téléphone)
            </p>
            <p className="mt-1 text-sm text-muted">« {sms} »</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href={`sms:${r.phone}?&body=${encodeURIComponent(sms)}`}
                className={buttonClass("secondary")}
              >
                <MessageSquare aria-hidden="true" />
                Envoyer par SMS
              </a>
              <a
                href={`https://wa.me/${phoneDigits(r.phone)}?text=${encodeURIComponent(sms)}`}
                target="_blank"
                rel="noopener"
                className={buttonClass("secondary")}
              >
                <MessageCircle aria-hidden="true" />
                WhatsApp
              </a>
            </div>
          </div>
        )}
      </Card>

      {sp.edit && (r.status === "confirmed" || r.status === "pending") && (
        <Card>
          <h2 className="mb-4 font-display text-xl font-semibold tracking-tight text-ink">
            Modifier la réservation
          </h2>
          <ActionForm action={updateReservationAction.bind(null, slug, r.id)} className="space-y-5">
            <BookingFields
              d={{
                firstName: r.first_name,
                lastName: r.last_name,
                phone: r.phone ?? undefined,
                email: r.email,
                date: r.date,
                time: fromMinutes(r.start_min),
                partySize: r.party_size,
                note: r.note,
                lang: r.lang,
              }}
              notifyLabel="Prévenir le client par email si la date, l'heure ou le nombre change"
              notifyDefault={r.status === "confirmed" && Boolean(r.email)}
            />
            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton pendingLabel="Enregistrement…">Enregistrer</SubmitButton>
              <Link href="?" className="text-sm text-muted underline underline-offset-4">
                Annuler
              </Link>
            </div>
          </ActionForm>
        </Card>
      )}
      {r.status === "pending" && !sp.edit && (
        <Link href="?edit=1" className="inline-block text-sm text-muted underline underline-offset-4">
          Modifier la demande avant de répondre
        </Link>
      )}

      <Card>
        <h2 className="mb-4 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted">
          <History aria-hidden="true" className="size-4" />
          Historique
        </h2>
        <ol className="relative space-y-3 text-sm before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-px before:bg-line">
          {events.map((e, i) => {
            let extra = "";
            try {
              const d = e.detail ? JSON.parse(e.detail) : null;
              if (d?.reason) extra = ` : « ${d.reason} »`;
              if (d?.error) extra = ` : ${d.error}`;
              if (d?.after)
                extra = ` : ${d.after.date} ${fromMinutes(d.after.start_min)}, ${d.after.party_size} pers.`;
            } catch {}
            return (
              <li key={i} className="relative flex flex-wrap gap-x-2 pl-6 text-ink-2">
                <span
                  aria-hidden="true"
                  className={cx(
                    "absolute top-1 left-0 size-[11px] rounded-full ring-4 ring-surface",
                    i === 0 ? "bg-brand" : "bg-line-strong",
                  )}
                />
                <span className="tabular-nums text-muted">
                  {formatTimestamp(e.created_at, restaurant.timezone)}
                </span>
                <span className="font-semibold">{ACTION_LABELS[e.action] ?? e.action}</span>
                <span>{extra}</span>
                {(e.name || e.email) && <span className="text-muted">par {e.name || e.email}</span>}
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}
