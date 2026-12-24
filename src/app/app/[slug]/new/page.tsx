import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Card, PageTitle } from "@/core/components/ui";
import { isDate, zonedNow } from "@/core/time";
import { requireRestaurant } from "@/modules/reservations/access";
import { createReservationAction } from "../actions";
import { BookingFields } from "../BookingFields";

export const metadata = { title: "Ajouter une réservation" };

export default async function NewReservationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const { restaurant } = await requireRestaurant(slug);
  const today = zonedNow(new Date(), restaurant.timezone).date;
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>Ajouter une réservation</PageTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Pour une réservation prise par téléphone ou sur place. Elle est confirmée directement et compte dans
        la capacité.
      </p>
      <Card>
        <ActionForm action={createReservationAction.bind(null, slug)} className="space-y-5">
          <BookingFields
            d={{ date: sp.date && isDate(sp.date) ? sp.date : today, time: "20:00" }}
            notifyLabel="Envoyer la confirmation par email (si email renseigné)"
            notifyDefault
          />
          <SubmitButton pendingLabel="Enregistrement…">Enregistrer la réservation</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
