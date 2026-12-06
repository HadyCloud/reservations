import { EmbedBuilder } from "@/components/EmbedBuilder";
import { Card, PageTitle } from "@/components/ui";
import { requireRestaurant } from "@/lib/auth";
import { baseUrl } from "@/lib/request";

export const metadata = { title: "Intégration" };

export default async function IntegrationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { restaurant } = await requireRestaurant(slug);
  return (
    <div>
      <PageTitle>Intégration au site web</PageTitle>
      <p className="-mt-2 mb-4 max-w-3xl text-sm text-stone-600">
        Collez ce code dans la page du site où la section « Réserver » doit apparaître. Les demandes arrivent
        ici. Le formulaire ne s&apos;affiche que sur <strong>{restaurant.website}</strong>
        {restaurant.allowedOrigins.length > 0 && ` (et ${restaurant.allowedOrigins.join(", ")})`}.
      </p>
      <Card>
        <EmbedBuilder origin={await baseUrl()} slug={restaurant.slug} name={restaurant.name} />
      </Card>
    </div>
  );
}
