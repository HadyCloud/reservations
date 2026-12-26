import { ArrowRight, ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmbedBuilder } from "@/components/EmbedBuilder";
import { ActionForm, SubmitButton } from "@/components/forms";
import { Badge, buttonClass, Card, Field, Notice, PageTitle, SelectField } from "@/components/ui";
import { requirePlatformAdmin } from "@/lib/auth";
import { canEmail } from "@/lib/email";
import { db } from "@/lib/env";
import { getRestaurantBySlug } from "@/lib/repo";
import { baseUrl } from "@/lib/request";
import {
  addMemberAction,
  inviteLinkAction,
  removeMemberAction,
  testEmailAction,
  updateRestaurantAction,
} from "../actions";
import { RestaurantFields } from "../RestaurantFields";

type Member = {
  id: number;
  email: string;
  name: string | null;
  role: "owner" | "staff";
  activated: number;
  last_login: number | null;
};

const CREATED_NOTICE: Record<string, string> = {
  sent: "Restaurant créé. Le restaurateur a reçu son invitation par email.",
  manual:
    "Restaurant créé. Les emails ne sont pas encore configurés : générez le lien d'activation du restaurateur (Comptes, ci-dessous) et envoyez-le-lui par SMS ou WhatsApp.",
  existing:
    "Restaurant créé. Le restaurateur avait déjà un compte : il voit ce restaurant dès sa prochaine connexion.",
};

const loginFormat = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const restaurant = await getRestaurantBySlug(db(), (await params).slug);
  return { title: restaurant?.name ?? "Restaurant" };
}

export default async function AdminRestaurantPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ created?: string; invite?: string }>;
}) {
  await requirePlatformAdmin();
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const r = await getRestaurantBySlug(db(), slug);
  if (!r) notFound();
  const { results: members } = await db()
    .prepare(
      `SELECT u.id, u.email, u.name, m.role, (u.password_hash IS NOT NULL) AS activated,
         (SELECT MAX(s.created_at) FROM sessions s WHERE s.user_id = u.id) AS last_login
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.restaurant_id = ? ORDER BY m.role, u.email`,
    )
    .bind(r.id)
    .all<Member>();
  const origin = await baseUrl();
  const emailReady = canEmail(r);

  return (
    <div className="space-y-6">
      <div>
        <PageTitle
          aside={
            <div className="flex flex-wrap gap-2">
              <a href={`/r/${r.slug}`} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
                Voir le formulaire
                <ExternalLink aria-hidden="true" />
              </a>
              <Link href={`/app/${r.slug}`} className={buttonClass("primary")}>
                Ouvrir l&apos;espace restaurant
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>
          }
        >
          {r.name}
        </PageTitle>
        <div className="-mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          <a
            href={r.website}
            target="_blank"
            rel="noreferrer"
            className="wrap-anywhere underline underline-offset-4"
          >
            {r.website.replace(/^https?:\/\//, "")}
          </a>
          <span aria-hidden="true">·</span>
          <span>{r.capacity} couverts</span>
          {!r.active && <Badge tone="cancelled">Désactivé : le formulaire ne s&apos;affiche plus</Badge>}
          <Badge tone={emailReady ? "confirmed" : "pending"}>
            {emailReady ? "Emails configurés" : "Emails non configurés"}
          </Badge>
        </div>
      </div>

      {sp.created && <Notice tone="ok">{CREATED_NOTICE[sp.invite ?? ""] ?? "Restaurant créé."}</Notice>}

      <Card className="space-y-3">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
            Code à coller dans le site du client
          </h2>
          <p className="mt-1 text-sm wrap-anywhere text-muted">
            Il affiche la section « Réserver », reliée à ce restaurant, à l&apos;endroit où il est collé. Il
            ne fonctionne que sur <strong>{r.website}</strong>
            {r.allowedOrigins.length > 0 && ` et ${r.allowedOrigins.join(", ")}`}.
          </p>
        </div>
        <EmbedBuilder origin={origin} slug={r.slug} name={r.name} />
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Comptes</h2>
          {members.length === 0 && (
            <p className="text-sm text-muted">Aucun compte : ajoutez celui du restaurateur ci-dessous.</p>
          )}
          <ul className="divide-y divide-line">
            {members.map((m) => (
              <li key={m.id} className="space-y-2 py-3 first:pt-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold wrap-anywhere text-ink">{m.name || m.email}</span>
                  {m.name && <span className="text-sm wrap-anywhere text-muted">{m.email}</span>}
                  <Badge>{m.role === "owner" ? "Responsable" : "Équipe"}</Badge>
                  {m.activated ? (
                    <Badge tone="confirmed">Activé</Badge>
                  ) : (
                    <Badge tone="pending">Invitation en attente</Badge>
                  )}
                </div>
                {m.last_login && (
                  <p className="text-xs text-muted">
                    Dernière connexion : {loginFormat.format(new Date(m.last_login))}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <ActionForm action={inviteLinkAction.bind(null, r.slug, m.id)} className="min-w-0 flex-1">
                    <SubmitButton variant="secondary" className="min-h-10" pendingLabel="…">
                      {m.activated ? "Lien nouveau mot de passe" : "Lien d'activation"}
                    </SubmitButton>
                  </ActionForm>
                  <ActionForm action={removeMemberAction.bind(null, r.slug, m.id)}>
                    <SubmitButton
                      variant="danger"
                      className="min-h-10"
                      confirm={`Retirer l'accès de ${m.email} à ${r.name} ?`}
                    >
                      Retirer
                    </SubmitButton>
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
          <ActionForm
            action={addMemberAction.bind(null, r.slug)}
            className="space-y-3 border-t border-line pt-4"
          >
            <h3 className="font-semibold text-ink">Ajouter un compte</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Email" name="email" type="email" required autoComplete="off" />
              <Field label="Nom (facultatif)" name="name" autoComplete="off" />
              <SelectField label="Rôle" name="role" defaultValue="owner" className="sm:col-span-2">
                <option value="owner">Responsable (réglages compris)</option>
                <option value="staff">Équipe (réservations seulement)</option>
              </SelectField>
            </div>
            <SubmitButton variant="secondary" pendingLabel="Ajout…">
              Ajouter et inviter
            </SubmitButton>
          </ActionForm>
        </Card>

        <Card className="space-y-4">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Emails</h2>
          {emailReady ? (
            <p className="text-sm wrap-anywhere text-muted">
              Envoi depuis <strong>{r.email_from}</strong> via le compte Brevo du restaurant. Les réponses des
              clients arrivent sur <strong>{r.reservation_email}</strong>.
            </p>
          ) : (
            <Notice tone="warn">
              Renseignez l&apos;adresse expéditeur et la clé API Brevo du restaurant dans la fiche ci-dessous.
              En attendant, les réservations fonctionnent et le restaurateur prévient ses clients par SMS en
              un clic.
            </Notice>
          )}
          <ActionForm action={testEmailAction.bind(null, r.slug)} className="space-y-3">
            <Field
              label="Envoyer un email de test à"
              name="to"
              type="email"
              defaultValue={r.reservation_email}
            />
            <div className="flex flex-wrap gap-2">
              <SubmitButton variant="secondary" pendingLabel="Envoi…" name="kind" value="test">
                Envoyer un email de test
              </SubmitButton>
              <SubmitButton variant="secondary" pendingLabel="Envoi…" name="kind" value="thank_you">
                Envoyer un exemple du remerciement
              </SubmitButton>
            </div>
          </ActionForm>
        </Card>
      </div>

      <section className="space-y-4" aria-labelledby="fiche">
        <h2 id="fiche" className="font-display text-2xl font-semibold tracking-tight text-ink">
          Fiche du restaurant
        </h2>
        <ActionForm action={updateRestaurantAction.bind(null, r.slug)} className="space-y-4">
          <RestaurantFields restaurant={r} />
          <Card>
            <label className="flex items-center gap-2 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                name="active"
                value="1"
                defaultChecked={Boolean(r.active)}
                className="size-4"
              />
              Restaurant actif (formulaire de réservation en ligne)
            </label>
          </Card>
          <SubmitButton pendingLabel="Enregistrement…">Enregistrer la fiche</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}
