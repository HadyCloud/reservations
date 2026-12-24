import { redirect } from "next/navigation";
import { PageTitle } from "@/core/components/ui";
import { requireWebsite } from "@/modules/websites/access";
import { OrderEditor } from "@/modules/websites/components/OrderEditor";
import { findCategory } from "@/modules/websites/menu";
import { getDraft } from "@/modules/websites/repo";
import { reorderAction } from "../actions";
import { BackLink } from "../BackLink";

export const metadata = { title: "Ordre des plats" };

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const { ctx, site } = await requireWebsite(slug);
  const draft = await getDraft(ctx.db, site.id);
  const category = draft && findCategory(draft.content, sp.category ?? "");
  if (!category) redirect(`/app/${slug}/carte`);
  return (
    <div className="mx-auto max-w-2xl">
      <BackLink slug={slug} anchor={`c-${category.id}`} />
      <PageTitle>Ordre : {category.name.fr}</PageTitle>
      <OrderEditor
        action={reorderAction.bind(null, slug, category.id)}
        dishes={category.items.map((i) => ({ id: i.id, name: i.name.fr }))}
      />
    </div>
  );
}
