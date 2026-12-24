import { Plus, Sparkles } from "lucide-react";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Card, Field, Notice, PageTitle, SelectField } from "@/core/components/ui";
import { db } from "@/core/env";
import { formatDate, zonedNow } from "@/core/time";
import { requireRestaurant } from "@/modules/reservations/access";
import { HoursEditor } from "@/modules/reservations/components/HoursEditor";
import { formatPhone } from "@/modules/reservations/phone";
import { specialDates, specialHoursText, specialOn } from "@/modules/reservations/special";
import { addSpecialDateAction, removeSpecialDateAction, settingsAction } from "../actions";

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);

export const metadata = { title: "Réglages" };

export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { restaurant, role } = await requireRestaurant(slug);
  const s = restaurant.settings;
  const today = zonedNow(new Date(), restaurant.timezone).date;
  // Special nights ("Open Wings"): the button is set in the platform admin, the restaurant adds the dates.
  const special = specialOn(s) ? await specialDates(db(), restaurant.id, today, "9999-12-31") : null;
  const canEdit = role !== "staff";
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>Réglages</PageTitle>
      {role === "staff" && (
        <div className="mb-4">
          <Notice tone="warn">Seul le responsable du restaurant peut modifier ces réglages.</Notice>
        </div>
      )}
      {special && (
        <Card className="mb-4 space-y-4">
          <div>
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-ink">
              <Sparkles aria-hidden="true" className="size-5 text-brand-ink" />
              {s.special.label}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Soirées « {s.special.label} » ({specialHoursText(s.special, "fr")}) : ces jours-là, pendant ces
              horaires, seules ces réservations sont possibles. Le bouton n&apos;apparaît dans le formulaire
              que s&apos;il reste une date à venir.
            </p>
          </div>
          {special.length > 0 ? (
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-field">
              {special.map((d) => (
                <li key={d} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span className="font-semibold text-ink">{capitalize(formatDate(d, "fr"))}</span>
                  {canEdit && (
                    <ActionForm action={removeSpecialDateAction.bind(null, slug, d)}>
                      <SubmitButton
                        variant="ghost"
                        className="min-h-9"
                        pendingLabel="…"
                        confirm={`Retirer le ${formatDate(d, "fr", { year: undefined })} ? Les réservations déjà prises restent.`}
                      >
                        Retirer
                      </SubmitButton>
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">
              Aucune date à venir : le bouton est caché dans le formulaire.
            </p>
          )}
          {canEdit && (
            <ActionForm
              action={addSpecialDateAction.bind(null, slug)}
              className="flex flex-wrap items-end gap-2"
            >
              <Field
                label="Nouvelle date"
                name="date"
                type="date"
                min={today}
                required
                className="min-w-44 flex-1"
              />
              <SubmitButton pendingLabel="Ajout…">
                <Plus aria-hidden="true" />
                Ajouter la date
              </SubmitButton>
            </ActionForm>
          )}
        </Card>
      )}
      <ActionForm action={settingsAction.bind(null, slug)} className="space-y-4">
        <Card className="space-y-2">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
            Réservations en ligne
          </h2>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              name="autoConfirm"
              value="1"
              defaultChecked={s.autoConfirm}
              className="mt-0.5 size-4 shrink-0"
            />
            <span>
              <span className="block font-semibold text-ink">Confirmer automatiquement</span>
              <span className="block text-muted">
                Le client reçoit sa confirmation par email dès qu&apos;il réserve, et vous êtes prévenu par
                email. Décochez pour accepter ou refuser vous-même chaque demande.
              </span>
            </span>
          </label>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Capacité et créneaux</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Couverts en même temps (capacité)"
              name="capacity"
              type="number"
              min={1}
              max={5000}
              required
              defaultValue={restaurant.capacity}
            />
            <SelectField label="Durée d'une table" name="durationMin" defaultValue={String(s.durationMin)}>
              {[60, 75, 90, 105, 120, 150, 180].map((m) => (
                <option key={m} value={m}>
                  {Math.floor(m / 60)}h{m % 60 ? String(m % 60).padStart(2, "0") : ""}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Créneaux proposés toutes les"
              name="slotStepMin"
              defaultValue={String(s.slotStepMin)}
            >
              <option value="15">15 minutes</option>
              <option value="30">30 minutes</option>
              <option value="60">1 heure</option>
            </SelectField>
            <SelectField
              label="Dernière réservation avant la fermeture"
              name="lastSlotBeforeCloseMin"
              defaultValue={String(s.lastSlotBeforeCloseMin)}
            >
              {[0, 30, 45, 60, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m === 0
                    ? "Jusqu'à la fermeture"
                    : m < 60
                      ? `${m} min avant`
                      : `${m / 60}h${m % 60 ? "30" : ""} avant`}
                </option>
              ))}
            </SelectField>
            <Field
              label="Personnes max. par réservation en ligne"
              name="maxPartyOnline"
              type="number"
              min={1}
              max={100}
              required
              defaultValue={s.maxPartyOnline}
              hint="Au-delà, le client est invité à vous contacter."
            />
            <SelectField
              label="Délai minimum avant l'arrivée"
              name="minLeadMin"
              defaultValue={String(s.minLeadMin)}
            >
              {[0, 30, 60, 120, 180, 240, 720, 1440].map((m) => (
                <option key={m} value={m}>
                  {m === 0
                    ? "Aucun"
                    : m < 60
                      ? `${m} minutes`
                      : m < 1440
                        ? `${m / 60} heure${m > 60 ? "s" : ""}`
                        : "La veille"}
                </option>
              ))}
            </SelectField>
            <Field
              label="Réservable jusqu'à (jours à l'avance)"
              name="maxAdvanceDays"
              type="number"
              min={1}
              max={365}
              required
              defaultValue={s.maxAdvanceDays}
            />
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
            Horaires d&apos;ouverture
          </h2>
          <p className="text-sm text-muted">
            Les créneaux proposés aux clients sont calculés à partir de ces horaires.
          </p>
          <HoursEditor name="hours" initial={restaurant.hours} />
        </Card>

        <Card className="space-y-4">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
            Contact des réservations
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Email (reçoit les nouvelles demandes)"
              name="reservation_email"
              type="email"
              required
              defaultValue={restaurant.reservation_email}
            />
            <Field
              label="Téléphone (facultatif)"
              name="reservation_phone"
              type="tel"
              defaultValue={restaurant.reservation_phone ? formatPhone(restaurant.reservation_phone) : ""}
              hint="Affiché aux groupes trop nombreux pour réserver en ligne."
            />
          </div>
        </Card>

        {role !== "staff" && (
          <SubmitButton pendingLabel="Enregistrement…">Enregistrer les réglages</SubmitButton>
        )}
      </ActionForm>
    </div>
  );
}
