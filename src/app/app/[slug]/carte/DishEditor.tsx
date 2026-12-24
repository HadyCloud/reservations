import { DishForm } from "@/modules/websites/components/DishForm";
import { hasPhotos, type Item, LIMITS, type Menu } from "@/modules/websites/menu";
import { saveDishAction } from "./actions";
import { photoUrl } from "./photo-url";

/** The form of a dish of this menu, new or not. */
export function DishEditor({
  slug,
  menu,
  category,
  dish,
}: {
  slug: string;
  menu: Menu;
  category: string;
  dish?: Item;
}) {
  return (
    <DishForm
      action={saveDishAction.bind(null, slug, dish?.id ?? null)}
      uploadUrl={`/app/${slug}/carte/photo`}
      dish={dish}
      photoUrl={dish?.photo && photoUrl(slug, dish.photo.small)}
      category={category}
      categories={menu.categories.map((c) => ({
        id: c.id,
        name: c.name.fr,
        photos: hasPhotos(c),
        priceLabels: c.priceLabels,
      }))}
      tags={menu.tags ?? {}}
      translated={menu.languages.length > 1}
      limits={{ name: LIMITS.name, description: LIMITS.description, addons: LIMITS.addons }}
    />
  );
}
