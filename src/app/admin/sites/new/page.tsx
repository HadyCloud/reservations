import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/core/auth";
import { getClientBySlug } from "@/core/clients";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { buttonClass, Card, PageTitle } from "@/core/components/ui";
import { db } from "@/core/env";
import { getRestaurantByClient } from "@/modules/reservations/repo";
import { clientsWithoutWebsite, getWebsiteByClient } from "@/modules/websites/repo";
import { OwnerFields } from "../../OwnerFields";
import { createSiteAction } from "../actions";
import { SiteFields } from "../SiteFields";

export const metadata = { title: "Nouveau site" };

/** `?client=`: adds the website of a client who already exists. */
export default async function NewSitePage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  await requirePlatformAdmin();
  const { client: slug } = await searchParams;
  const client = slug ? await getClientBySlug(db(), slug) : null;
  if (slug && !client) notFound();
  if (client && (await getWebsiteByClient(db(), client.id))) redirect(`/admin/sites/${slug}`);
  const [restaurant, others] = await Promise.all([
    client && getRestaurantByClient(db(), client.id),
    client ? [] : clientsWithoutWebsite(db()),
  ]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>{client ? `Site de ${client.name}` : "Nouveau site"}</PageTitle>
      {others.length > 0 && (
        <Card className="mb-4 space-y-3">
          <h2 className="font-semibold text-ink">C&apos;est le site d&apos;un client que vous avez déjà ?</h2>
          <div className="flex flex-wrap gap-2">
            {others.map((c) => (
              <Link
                key={c.slug}
                href={`/admin/sites/new?client=${c.slug}`}
                className={buttonClass("secondary", "min-h-10")}
              >
                {c.name}
              </Link>
            ))}
          </div>
          <p className="text-sm text-muted">Sinon, remplissez la fiche d&apos;un nouveau client.</p>
        </Card>
      )}
      <ActionForm action={createSiteAction} className="space-y-4">
        {client && <input type="hidden" name="client" value={client.slug} />}
        <SiteFields name={client ? undefined : { slug: true }} website={restaurant?.website} />
        {!client && <OwnerFields />}
        <SubmitButton pendingLabel="Création…">Ajouter le site</SubmitButton>
      </ActionForm>
    </div>
  );
}
