import { requirePlatformAdmin } from "@/core/auth";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Card, Field, PageTitle } from "@/core/components/ui";
import { createRestaurantAction } from "../actions";
import { RestaurantFields } from "../RestaurantFields";

export const metadata = { title: "Nouveau restaurant" };

export default async function NewRestaurantPage() {
  await requirePlatformAdmin();
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>Nouveau restaurant</PageTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Avec ce que le client vous a fourni. Vous obtiendrez ensuite le code de la section « Réserver » à
        coller dans son site.
      </p>
      <ActionForm action={createRestaurantAction} className="space-y-4">
        <RestaurantFields />
        <Card className="space-y-4">
          <div>
            <h2 className="font-display text-xl font-semibold tracking-tight text-ink">
              Compte du restaurateur
            </h2>
            <p className="mt-1 text-sm text-muted">
              Il reçoit un lien pour choisir son mot de passe (par email si les emails sont configurés, sinon
              vous lui envoyez le lien).
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Email du restaurateur"
              name="owner_email"
              type="email"
              required
              autoComplete="off"
            />
            <Field label="Son nom (facultatif)" name="owner_name" autoComplete="off" />
          </div>
        </Card>
        <SubmitButton pendingLabel="Création…">Créer le restaurant</SubmitButton>
      </ActionForm>
    </div>
  );
}
