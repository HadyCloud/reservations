import { notFound, redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/core/auth";
import { getClientBySlug } from "@/core/clients";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Card, PageTitle } from "@/core/components/ui";
import { db } from "@/core/env";
import { getRestaurantByClient } from "@/modules/reservations/repo";
import { getWebsiteByClient } from "@/modules/websites/repo";
import { OwnerFields } from "../../OwnerFields";
import { createRestaurantAction } from "../actions";
import { RestaurantFields } from "../RestaurantFields";

export const metadata = { title: "Nouveau restaurant" };

/** `?client=`: adds the bookings to a client who already exists (from the sheet of its website). */
export default async function NewRestaurantPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
}) {
  await requirePlatformAdmin();
  const { client: slug } = await searchParams;
  const client = slug ? await getClientBySlug(db(), slug) : null;
  if (slug && !client) notFound();
  if (client && (await getRestaurantByClient(db(), client.id))) redirect(`/admin/reservations/${slug}`);
  const site = client && (await getWebsiteByClient(db(), client.id));
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>{client ? `Réservations de ${client.name}` : "Nouveau restaurant"}</PageTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Avec ce que le client vous a fourni. Vous obtiendrez ensuite le code de la section « Réserver » à
        coller dans son site.
      </p>
      <ActionForm action={createRestaurantAction} className="space-y-4">
        <RestaurantFields client={client} website={site?.public_url} />
        {client ? (
          <Card>
            <p className="text-sm text-muted">
              Les comptes de {client.name} restent les mêmes : les réservations s&apos;ajoutent à leur espace.
            </p>
          </Card>
        ) : (
          <OwnerFields required />
        )}
        <SubmitButton pendingLabel="Création…">
          {client ? "Ajouter les réservations" : "Créer le restaurant"}
        </SubmitButton>
      </ActionForm>
    </div>
  );
}
