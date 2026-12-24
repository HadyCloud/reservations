import type { Client } from "@/core/clients";
import { Card, Field, SelectField, TextArea } from "@/core/components/ui";
import { HoursEditor } from "@/modules/reservations/components/HoursEditor";
import { formatPhone } from "@/modules/reservations/phone";
import type { Restaurant } from "@/modules/reservations/repo";
import { DEFAULT_SPECIAL, type WeekHours } from "@/modules/reservations/settings";

const LUNCH = { open: "12:00", close: "15:00" };
const DINNER = { open: "19:00", close: "23:00" };

/** Starting point for a new restaurant: lunch and dinner every day, adjusted in the editor. */
export const STARTER_HOURS: WeekHours = {
  0: [LUNCH, DINNER],
  1: [LUNCH, DINNER],
  2: [LUNCH, DINNER],
  3: [LUNCH, DINNER],
  4: [LUNCH, DINNER],
  5: [LUNCH, DINNER],
  6: [LUNCH, DINNER],
};

/**
 * Fields shared by "Nouveau restaurant" and the restaurant sheet in /admin. `client`: the new restaurant belongs
 * to a client who already exists, with its website.
 */
export function RestaurantFields({
  restaurant: r,
  client,
  website,
}: {
  restaurant?: Restaurant;
  client?: Client | null;
  website?: string;
}) {
  return (
    <>
      <Card className="space-y-4">
        <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Restaurant</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Nom"
            name="name"
            required
            maxLength={80}
            defaultValue={r?.name ?? client?.name}
            placeholder="Maison L"
          />
          {client && <input type="hidden" name="client" value={client.slug} />}
          {!r && !client && (
            <Field
              label="Identifiant (dans le lien)"
              name="slug"
              maxLength={40}
              pattern="[a-z0-9\-]*"
              placeholder="maison-l"
              hint="Minuscules, chiffres et tirets. Laissez vide pour le générer depuis le nom. Il ne change plus ensuite."
            />
          )}
          <Field
            label="Site web"
            name="website"
            type="url"
            required
            defaultValue={r?.website ?? website}
            placeholder="https://www.restaurant.fr"
            hint="Le formulaire ne s'affiche que sur ce site (avec ou sans www)."
          />
          <TextArea
            label="Autres adresses autorisées (facultatif)"
            name="allowed_origins"
            rows={2}
            defaultValue={r?.allowedOrigins.join("\n")}
            placeholder="https://restaurant.workers.dev"
            hint="Une adresse par ligne, par exemple celle de la prévisualisation du site."
          />
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Capacité et horaires</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Couverts en même temps (capacité)"
            name="capacity"
            type="number"
            min={1}
            max={5000}
            required
            defaultValue={r?.capacity}
            placeholder="80"
          />
          {r ? (
            <p className="self-end text-sm text-muted">
              Durée d&apos;une table, pas des créneaux, délais : dans les Réglages de l&apos;espace
              restaurant.
            </p>
          ) : (
            <SelectField label="Durée d'une table" name="durationMin" defaultValue="90">
              {[60, 75, 90, 105, 120, 150, 180].map((m) => (
                <option key={m} value={m}>
                  {Math.floor(m / 60)}h{m % 60 ? String(m % 60).padStart(2, "0") : ""}
                </option>
              ))}
            </SelectField>
          )}
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-ink">Horaires d&apos;ouverture</p>
          <HoursEditor name="hours" initial={r?.hours ?? STARTER_HOURS} />
          <p className="mt-2 text-xs text-muted">
            Dernière réservation 1h avant la fermeture (modifiable dans les Réglages).
          </p>
        </div>
      </Card>

      <Card className="space-y-4">
        <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
          Contact des réservations
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Email de réservation"
            name="reservation_email"
            type="email"
            required
            defaultValue={r?.reservation_email}
            placeholder="contact@restaurant.fr"
            hint="Reçoit les nouvelles demandes. Les clients qui répondent à un email écrivent ici."
          />
          <Field
            label="Téléphone (facultatif)"
            name="reservation_phone"
            type="tel"
            defaultValue={r?.reservation_phone ? formatPhone(r.reservation_phone) : ""}
            hint="Proposé aux groupes trop nombreux pour réserver en ligne."
          />
        </div>
      </Card>

      <Card className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
            Emails aux clients (compte Brevo du restaurant)
          </h2>
          <p className="mt-1 text-sm text-muted">
            Chaque restaurant envoie depuis son propre compte Brevo (gratuit, 300 emails par jour). Dans Brevo
            : ajoutez et validez l&apos;adresse expéditeur (menu Expéditeurs), puis créez une clé API (menu
            SMTP &amp; API → Clés API). Sans ces réglages, les réservations marchent quand même : le
            restaurateur prévient ses clients par SMS en un clic.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Adresse expéditeur (validée dans Brevo)"
            name="email_from"
            type="email"
            defaultValue={r?.email_from ?? ""}
            placeholder="restaurant@gmail.com"
          />
          <Field
            label="Nom affiché"
            name="email_from_name"
            defaultValue={r?.email_from_name ?? ""}
            placeholder={r?.name ?? "Nom du restaurant"}
          />
          <Field
            label="Clé API Brevo"
            name="brevo_key"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            placeholder={r?.brevo_key_enc ? "•••••••• (enregistrée)" : "xkeysib-…"}
            hint={
              r?.brevo_key_enc
                ? "Une clé est enregistrée (chiffrée, jamais réaffichée). Laissez vide pour la garder."
                : "Stockée chiffrée, jamais réaffichée."
            }
          />
          {r?.brevo_key_enc && (
            <label className="flex items-center gap-2 self-end pb-3 text-sm text-ink-2">
              <input type="checkbox" name="remove_brevo_key" value="1" className="size-4" />
              Supprimer la clé enregistrée
            </label>
          )}
        </div>
      </Card>

      <Card className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Après la visite</h2>
          <p className="mt-1 text-sm text-muted">
            Le lendemain vers 11 h, chaque client venu reçoit un email de remerciement qui l&apos;invite à
            laisser un avis Google (rien n&apos;est offert en échange : Google l&apos;interdit). Tout est
            automatique : le restaurateur voit seulement « Client remercié par email » dans l&apos;historique
            de la réservation. Nécessite les emails Brevo ci-dessus.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            name="thank_you"
            value="1"
            defaultChecked={Boolean(r?.settings.thankYou)}
            className="size-4"
          />
          Envoyer un email de remerciement le lendemain
        </label>
        <Field
          label="Lien pour laisser un avis Google"
          name="review_url"
          type="url"
          defaultValue={r?.settings.reviewUrl ?? ""}
          placeholder="https://g.page/r/…/review"
          hint="Fiche Google du restaurant → « Demander des avis » → copier le lien."
        />
      </Card>

      <Card className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Bouton spécial</h2>
          <p className="mt-1 text-sm text-muted">
            Pour des soirées à part, pas tous les jours (ex. « Open Wings »). Le formulaire affiche alors un
            choix « Réservation classique » | « Open Wings » dès qu&apos;une date est à venir, et le
            restaurateur ajoute ses dates dans ses Réglages. Ces jours-là, pendant ces horaires, seules ces
            réservations sont possibles. Le bouton peut être renommé pour autre chose (brunch, karaoké…).
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            name="special_enabled"
            value="1"
            defaultChecked={Boolean(r?.settings.special.enabled)}
            className="size-4"
          />
          Activer le bouton spécial
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Nom du bouton"
            name="special_label"
            maxLength={40}
            defaultValue={r?.settings.special.label ?? ""}
            placeholder="Open Wings"
          />
          <Field
            label="Description courte (facultatif)"
            name="special_description"
            maxLength={160}
            defaultValue={r?.settings.special.description ?? ""}
            placeholder="Ailes de poulet à volonté"
            hint="Affichée sous le bouton quand le client le choisit."
          />
          <Field
            label="Horaires des services"
            name="special_sittings"
            defaultValue={(r?.settings.special.sittings ?? DEFAULT_SPECIAL.sittings)
              .map((w) => `${w.open}-${w.close}`)
              .join(", ")}
            placeholder="19:00-20:30, 21:00-22:30"
            hint="Un ou plusieurs services, séparés par une virgule."
          />
          <label className="flex items-start gap-2 self-end text-sm font-semibold text-ink sm:col-span-2">
            <input
              type="checkbox"
              name="special_start_only"
              value="1"
              defaultChecked={Boolean(r?.settings.special.startOnly)}
              className="mt-0.5 size-4"
            />
            Réservation seulement à l&apos;heure de début de chaque service (ex. 19h et 21h)
          </label>
        </div>
      </Card>
    </>
  );
}
