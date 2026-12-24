import { ArrowRight, ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/core/auth";
import { getClientBySlug } from "@/core/clients";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Badge, buttonClass, Card, Field, Notice, PageTitle } from "@/core/components/ui";
import { db } from "@/core/env";
import { baseUrl } from "@/core/request";
import { EmbedBuilder } from "@/modules/reservations/components/EmbedBuilder";
import { canEmail } from "@/modules/reservations/email";
import { getRestaurantByClient } from "@/modules/reservations/repo";
import { getWebsiteByClient } from "@/modules/websites/repo";
import { AccountsCard } from "../../AccountsCard";
import { testEmailAction, updateRestaurantAction } from "../actions";
import { RestaurantFields } from "../RestaurantFields";

const CREATED_NOTICE: Record<string, string> = {
  sent: "Restaurant créé. Le restaurateur a reçu son invitation par email.",
  manual:
    "Restaurant créé. Les emails ne sont pas encore configurés : générez le lien d'activation du restaurateur (Comptes, ci-dessous) et envoyez-le-lui par SMS ou WhatsApp.",
  existing:
    "Restaurant créé. Le restaurateur avait déjà un compte : il voit ce restaurant dès sa prochaine connexion.",
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const client = await getClientBySlug(db(), (await params).slug);
  return { title: client?.name ?? "Restaurant" };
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
  const client = await getClientBySlug(db(), slug);
  const r = client && (await getRestaurantByClient(db(), client.id));
  if (!r) notFound();
  const [origin, site] = await Promise.all([baseUrl(), getWebsiteByClient(db(), client.id)]);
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
              <Link
                href={site ? `/admin/sites/${slug}` : `/admin/sites/new?client=${slug}`}
                className={buttonClass("secondary")}
              >
                {site ? "Fiche du site web" : "Ajouter son site web"}
              </Link>
              <Link href={`/app/${slug}`} className={buttonClass("primary")}>
                Ouvrir l&apos;espace restaurant
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>
          }
        >
          {r.name}
        </PageTitle>
        <div className="-mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
          <a href={r.website} target="_blank" rel="noreferrer" className="underline underline-offset-4">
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
          <p className="mt-1 text-sm text-muted">
            Il affiche la section « Réserver », reliée à ce restaurant, à l&apos;endroit où il est collé. Il
            ne fonctionne que sur <strong>{r.website}</strong>
            {r.allowedOrigins.length > 0 && ` et ${r.allowedOrigins.join(", ")}`}.
          </p>
        </div>
        <EmbedBuilder origin={origin} slug={r.slug} name={r.name} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <AccountsCard client={client} bookings />

        <Card className="space-y-4">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Emails</h2>
          {emailReady ? (
            <p className="text-sm text-muted">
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
          <ActionForm action={testEmailAction.bind(null, slug)} className="space-y-3">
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
        <ActionForm action={updateRestaurantAction.bind(null, slug)} className="space-y-4">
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
