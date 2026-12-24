import { redirect } from "next/navigation";
import { PageTitle } from "@/core/components/ui";
import { requireWebsite } from "@/modules/websites/access";
import { findCategory } from "@/modules/websites/menu";
import { getDraft } from "@/modules/websites/repo";
import { BackLink } from "../BackLink";
import { DishEditor } from "../DishEditor";

export const metadata = { title: "Nouveau plat" };

export default async function NewDishPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const { ctx, site } = await requireWebsite(slug);
  const menu = (await getDraft(ctx.db, site.id))?.content;
  const category = menu && (findCategory(menu, sp.category ?? "") ?? menu.categories[0]);
  if (!category) redirect(`/app/${slug}/carte`);
  return (
    <div className="mx-auto max-w-2xl">
      <BackLink slug={slug} anchor={`c-${category.id}`} />
      <PageTitle>Nouveau plat</PageTitle>
      <DishEditor slug={slug} menu={menu} category={category.id} />
    </div>
  );
}
