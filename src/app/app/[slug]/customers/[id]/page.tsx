import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Badge, buttonClass, Card, TextArea } from "@/core/components/ui";
import { db } from "@/core/env";
import { formatDate, formatTime, zonedNow } from "@/core/time";
import { requireRestaurant } from "@/modules/reservations/access";
import { formatPhone, realPhone } from "@/modules/reservations/phone";
import { customerHistory, getCustomer } from "@/modules/reservations/repo";
import { displayStatus, STATUS_LABELS } from "@/modules/reservations/status";
import { customerNoteAction } from "../../actions";

export default async function CustomerPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id: idParam } = await params;
  const { restaurant } = await requireRestaurant(slug);
  const id = Number(idParam);
  if (!Number.isInteger(id)) notFound();
  const database = db();
  const customer = await getCustomer(database, restaurant.id, id);
  if (!customer) notFound();
  const history = await customerHistory(database, restaurant.id, id);
  const now = zonedNow(new Date(), restaurant.timezone);
  const statuses = history.map((r) => displayStatus(r, now));
  const visits = statuses.filter((s) => s === "completed").length;
  const noShows = statuses.filter((s) => s === "no_show").length;
  const lastVisit = history.find((r) => displayStatus(r, now) === "completed");
  const phone = realPhone(customer.phone);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Card className="space-y-4">
        <div>
          <h1 className="font-display text-[1.75rem] font-semibold leading-tight tracking-tight text-ink sm:text-3xl">
            {customer.first_name} {customer.last_name}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Client depuis le {formatDate(customer.created_at.slice(0, 10), "fr", { weekday: undefined })}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {customer.phone.startsWith("anon-") ? (
            <span className="text-sm text-muted">Données anonymisées (inactif depuis 3 ans)</span>
          ) : (
            phone && (
              <a href={`tel:${phone}`} className={buttonClass("secondary", "justify-start")}>
                📞 <span className="tabular-nums">{formatPhone(phone)}</span>
              </a>
            )
          )}
          {customer.email && (
            <a href={`mailto:${customer.email}`} className={buttonClass("secondary", "justify-start")}>
              ✉️ <span className="truncate">{customer.email}</span>
            </a>
          )}
        </div>
        <dl className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl bg-surface-2 p-3">
            <dt className="text-xs font-semibold text-muted">Visites</dt>
            <dd className="text-2xl font-bold tabular-nums">{visits}</dd>
          </div>
          <div className="rounded-xl bg-surface-2 p-3">
            <dt className="text-xs font-semibold text-muted">No-show</dt>
            <dd className="text-2xl font-bold tabular-nums">{noShows}</dd>
          </div>
          <div className="rounded-xl bg-surface-2 p-3">
            <dt className="text-xs font-semibold text-muted">Dernière visite</dt>
            <dd className="text-sm font-bold">
              {lastVisit ? formatDate(lastVisit.date, "fr", { weekday: undefined, month: "short" }) : "—"}
            </dd>
          </div>
        </dl>
        <ActionForm action={customerNoteAction.bind(null, slug, customer.id)} className="space-y-3">
          <TextArea
            label="Note interne (visible seulement par l'équipe)"
            name="internal_note"
            maxLength={1000}
            defaultValue={customer.internal_note ?? ""}
            placeholder="Ex. : allergie aux noix, aime la terrasse, client fidèle…"
          />
          <SubmitButton variant="secondary" pendingLabel="Enregistrement…">
            Enregistrer la note
          </SubmitButton>
        </ActionForm>
      </Card>

      <Card>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-muted">Réservations</h2>
        <ul className="divide-y divide-line">
          {history.map((r, i) => (
            <li key={r.id}>
              <Link
                href={`/app/${slug}/reservations/${r.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 hover:bg-surface-2"
              >
                <span className="font-semibold text-ink first-letter:uppercase">
                  {formatDate(r.date, "fr", { weekday: "short", month: "short" })}
                </span>
                <span className="tabular-nums text-ink-2">{formatTime(r.start_min, "fr")}</span>
                <span className="text-muted">{r.party_size} pers.</span>
                <Badge tone={statuses[i] ?? "neutral"}>{STATUS_LABELS[statuses[i] ?? "pending"]}</Badge>
                {r.note && <span className="w-full truncate text-sm italic text-muted">« {r.note} »</span>}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
