import { ArrowRight, ExternalLink, Languages } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/core/auth";
import { getClientBySlug } from "@/core/clients";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Badge, buttonClass, Card, Notice, PageTitle } from "@/core/components/ui";
import { db } from "@/core/env";
import { getRestaurantByClient } from "@/modules/reservations/repo";
import { siteContext } from "@/modules/websites/access";
import { PublicationProgress } from "@/modules/websites/components/PublicationProgress";
import {
  PUBLICATION_ERROR,
  PublicationBadge,
  publicationDate,
} from "@/modules/websites/components/publications";
import { MENU_PATH, type Menu } from "@/modules/websites/menu";
import { openDraft, refreshPublication } from "@/modules/websites/publish";
import { getWebsiteByClient, listPublications, type Publication } from "@/modules/websites/repo";
import { translationTasks } from "@/modules/websites/translations";
import { AccountsCard } from "../../AccountsCard";
import { testPublicationAction, updateSiteAction } from "../actions";
import { SiteFields } from "../SiteFields";

const INVITED: Record<string, string> = {
  sent: "Le restaurateur a reçu son invitation par email.",
  manual:
    "Générez le lien d'activation du restaurateur (Comptes, ci-dessous) et envoyez-le-lui par SMS ou WhatsApp.",
  existing: "Le restaurateur avait déjà un compte : il voit cet espace dès sa prochaine connexion.",
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const client = await getClientBySlug(db(), (await params).slug);
  return { title: client?.name ?? "Site" };
}

export default async function AdminSitePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ created?: string; invite?: string }>;
}) {
  await requirePlatformAdmin();
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const client = await getClientBySlug(db(), slug);
  const site = client && (await getWebsiteByClient(db(), client.id));
  if (!site) notFound();
  const ctx = await siteContext(site);
  const [restaurant, opened, publications] = await Promise.all([
    getRestaurantByClient(db(), client.id),
    site.repo ? openDraft(ctx) : null,
    listPublications(db(), site.id, { limit: 10, tests: true }),
  ]);
  const last = publications[0];
  if (last) last.status = await refreshPublication(ctx, last);

  return (
    <div className="space-y-6">
      <div>
        <PageTitle
          aside={
            <div className="flex flex-wrap gap-2">
              <Link
                href={restaurant ? `/admin/reservations/${slug}` : `/admin/reservations/new?client=${slug}`}
                className={buttonClass("secondary")}
              >
                {restaurant ? "Fiche des réservations" : "Ajouter les réservations"}
              </Link>
              {site.repo && (
                <Link href={`/app/${slug}/carte`} className={buttonClass("primary")}>
                  Ouvrir la carte
                  <ArrowRight aria-hidden="true" />
                </Link>
              )}
            </div>
          }
        >
          {client.name}
        </PageTitle>
        <a
          href={site.public_url}
          target="_blank"
          rel="noreferrer"
          className="-mt-2 inline-flex items-center gap-1 text-sm text-muted underline underline-offset-4"
        >
          {site.public_url.replace(/^https?:\/\//, "")}
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      </div>

      {sp.created && <Notice tone="ok">Site ajouté. {INVITED[sp.invite ?? ""]}</Notice>}

      <div className="grid gap-6 lg:grid-cols-2">
        <MenuCard slug={slug} menu={opened?.draft?.base ?? null} problem={opened?.problem ?? null} />
        <AccountsCard client={client} bookings={Boolean(restaurant)} />
      </div>

      {site.repo && <PublicationsCard slug={slug} publications={publications} />}

      <section className="space-y-4" aria-labelledby="fiche">
        <h2 id="fiche" className="font-display text-2xl font-semibold tracking-tight text-ink">
          Fiche du site
        </h2>
        <ActionForm action={updateSiteAction.bind(null, slug)} className="space-y-4">
          <SiteFields site={site} name={restaurant ? undefined : { value: client.name, slug: false }} />
          <Card>
            <label className="flex items-center gap-2 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                name="menu_open"
                value="1"
                defaultChecked={Boolean(site.menu_open)}
                className="size-4 accent-brand"
              />
              Le client peut modifier sa carte (onglet « Ma carte »)
            </label>
          </Card>
          <SubmitButton pendingLabel="Enregistrement…">Enregistrer la fiche</SubmitButton>
        </ActionForm>
      </section>
    </div>
  );
}

const languageNames = new Intl.DisplayNames("fr", { type: "language" });

function MenuCard({ slug, menu, problem }: { slug: string; menu: Menu | null; problem: string | null }) {
  const dishes = menu?.categories.reduce((n, c) => n + c.items.length, 0);
  const toTranslate = menu ? translationTasks(menu).length : 0;
  return (
    <Card className="space-y-4">
      <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Carte</h2>
      {problem && <Notice tone="error">{problem}</Notice>}
      {!menu && !problem && (
        <p className="text-sm text-muted">
          Pas encore branchée : choisissez le repo du site dans la fiche ci-dessous. Il doit contenir le
          fichier <code>{MENU_PATH}</code>.
        </p>
      )}
      {menu && (
        <>
          <p className="text-sm text-ink-2">
            {dishes} plats dans {menu.categories.length} catégories, en{" "}
            {menu.languages.map((lang) => languageNames.of(lang)).join(", ")}.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={toTranslate ? "pending" : "confirmed"}>
              {toTranslate
                ? `${toTranslate} texte${toTranslate > 1 ? "s" : ""} à traduire`
                : "Tout est traduit"}
            </Badge>
            {toTranslate > 0 && (
              <Link
                href={`/admin/sites/${slug}/translations`}
                className={buttonClass("secondary", "min-h-10")}
              >
                <Languages aria-hidden="true" />
                Traduire
              </Link>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

const KIND = { menu: "Carte", translations: "Traductions", test: "Test" } as const;

function PublicationsCard({ slug, publications }: { slug: string; publications: Publication[] }) {
  const last = publications[0];
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="font-display text-xl font-semibold tracking-tight text-ink">Mises en ligne</h2>
          <p className="mt-1 text-sm text-muted">
            Le test envoie un commit qui ne change rien pour les visiteurs, puis vérifie que le site le
            montre. À faire avant d&apos;ouvrir la carte au client.
          </p>
        </div>
        <ActionForm action={testPublicationAction.bind(null, slug)}>
          <SubmitButton variant="secondary" pendingLabel="Envoi…">
            Tester la mise en ligne
          </SubmitButton>
        </ActionForm>
      </div>
      {last?.status === "building" && (
        <PublicationProgress statusUrl={`/app/${slug}/carte/status?id=${last.id}`}>
          Il faut une à trois minutes.
        </PublicationProgress>
      )}
      {publications.length === 0 ? (
        <p className="text-sm text-muted">Aucune mise en ligne pour l&apos;instant.</p>
      ) : (
        <ul className="divide-y divide-line">
          {publications.map((p) => (
            <li key={p.id} className="space-y-1 py-3 text-sm first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-ink">{publicationDate(p.created_at)}</span>
                <PublicationBadge status={p.status} />
                <span className="text-muted">
                  {KIND[p.kind]}
                  {p.author && ` · ${p.author}`}
                </span>
              </div>
              {p.kind !== "test" && (
                <p className="text-ink-2">
                  {p.summary.slice(0, 3).join(" · ")}
                  {p.summary.length > 3 && ` · et ${p.summary.length - 3} de plus`}
                </p>
              )}
              {p.error && (
                <p className="text-bad-ink">
                  {PUBLICATION_ERROR[p.error]}{" "}
                  {p.details_url && (
                    <a
                      href={p.details_url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold underline underline-offset-4"
                    >
                      Ouvrir Cloudflare
                    </a>
                  )}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
