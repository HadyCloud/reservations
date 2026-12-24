import { ArrowUpDown, ChevronRight, ExternalLink, History, ImageIcon, Plus } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import type { Role } from "@/core/auth";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Badge, buttonClass, Card, cx, Notice, PageTitle } from "@/core/components/ui";
import { requireWebsite } from "@/modules/websites/access";
import { type Change, listChanges } from "@/modules/websites/changes";
import { PublicationProgress } from "@/modules/websites/components/PublicationProgress";
import { PUBLICATION_ERROR, publicationDate } from "@/modules/websites/components/publications";
import { type Category, hasPhotos, type Item } from "@/modules/websites/menu";
import { formatAmount } from "@/modules/websites/price";
import { openDraft, refreshPublication } from "@/modules/websites/publish";
import { listPublications, type Publication } from "@/modules/websites/repo";
import { publishAgainAction } from "./actions";
import { photoUrl } from "./photo-url";

export const metadata = { title: "Ma carte" };

export default async function MenuPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { ctx, site, role } = await requireWebsite(slug);
  const [{ draft, problem, conflicts }, [last]] = await Promise.all([
    openDraft(ctx),
    listPublications(ctx.db, site.id, { limit: 1 }),
  ]);
  // Two versions of the same dish: nothing can go online before the choice.
  if (conflicts.length) redirect(`/app/${slug}/carte/publish`);
  const status = last && (await refreshPublication(ctx, last));
  const base = `/app/${slug}/carte`;
  const menu = draft?.content;
  const changes = draft ? listChanges(draft.base, draft.content) : [];
  const changeOf = new Map(changes.map((c) => [c.id, c]));

  return (
    <div>
      <PageTitle
        aside={
          <div className="flex flex-wrap gap-2">
            <Link href={`${base}/history`} className={buttonClass("secondary", "min-h-10")}>
              <History aria-hidden="true" />
              Historique
            </Link>
            <a
              href={site.public_url}
              target="_blank"
              rel="noreferrer"
              className={buttonClass("secondary", "min-h-10")}
            >
              Voir le site
              <ExternalLink aria-hidden="true" />
            </a>
          </div>
        }
      >
        Ma carte
      </PageTitle>

      <div className="space-y-3">
        {problem && (
          <Notice tone="warn">
            {menu
              ? "Votre site ne répond pas pour l'instant : vous pouvez modifier la carte, mais pas encore la mettre en ligne."
              : "Votre carte n'est pas disponible pour l'instant. Réessayez dans quelques minutes."}
            {role === "admin" && <span className="mt-1 block font-semibold">{problem}</span>}
          </Notice>
        )}
        {last && status && <LastPublication slug={slug} publication={last} status={status} role={role} />}
      </div>

      {menu && (
        <>
          <nav
            aria-label="Catégories"
            className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
          >
            {menu.categories.map((c) => (
              <a
                key={c.id}
                href={`#c-${c.id}`}
                className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-line bg-field px-4 text-sm font-semibold text-ink-2 hover:border-line-strong"
              >
                {c.name.fr}
              </a>
            ))}
          </nav>
          <div className="mt-6 space-y-8">
            {menu.categories.map((category) => (
              <CategorySection key={category.id} slug={slug} category={category} changes={changeOf} />
            ))}
          </div>
        </>
      )}

      {changes.length > 0 && (
        <div className="sticky bottom-4 z-10 mt-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-ink px-4 py-3 text-canvas shadow-pop">
          <p className="text-sm">
            <strong className="font-semibold">
              {changes.length} changement{changes.length > 1 ? "s" : ""}
            </strong>{" "}
            à publier
          </p>
          <Link href={`${base}/publish`} className={buttonClass("primary", "min-h-10")}>
            Voir et publier
          </Link>
        </div>
      )}
    </div>
  );
}

function LastPublication({
  slug,
  publication: p,
  status,
  role,
}: {
  slug: string;
  publication: Publication;
  status: Publication["status"];
  role: Role;
}) {
  if (status === "building") {
    return (
      <PublicationProgress statusUrl={`/app/${slug}/carte/status?id=${p.id}`}>
        Votre site affichera la nouvelle carte d&apos;ici quelques minutes. Vous pouvez quitter cette page.
      </PublicationProgress>
    );
  }
  if (status === "live") {
    return <p className="text-sm text-muted">Dernière mise en ligne le {publicationDate(p.created_at)}.</p>;
  }
  return (
    <Notice tone="error">
      <p>
        <strong className="font-semibold">
          La mise en ligne du {publicationDate(p.created_at)} n&apos;a pas marché.
        </strong>{" "}
        Votre site montre toujours la carte d&apos;avant. Réessayez, et prévenez Locabey si cela continue.
      </p>
      {role === "admin" && p.error && <p className="mt-1 font-semibold">{PUBLICATION_ERROR[p.error]}</p>}
      {p.commit_sha && (
        <ActionForm action={publishAgainAction.bind(null, slug, p.id)} className="mt-2">
          <SubmitButton variant="secondary" className="min-h-10" pendingLabel="Envoi…">
            Réessayer
          </SubmitButton>
        </ActionForm>
      )}
    </Notice>
  );
}

function CategorySection({
  slug,
  category,
  changes,
}: {
  slug: string;
  category: Category;
  changes: Map<string, Change>;
}) {
  const query = `?category=${category.id}`;
  return (
    <section id={`c-${category.id}`} aria-labelledby={`t-${category.id}`} className="scroll-mt-32">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id={`t-${category.id}`} className="font-display text-2xl font-semibold tracking-tight text-ink">
          {category.name.fr}{" "}
          <span className="font-sans text-sm font-normal text-muted">{category.items.length}</span>
        </h2>
        <div className="flex gap-2">
          <Link href={`/app/${slug}/carte/new${query}`} className={buttonClass("secondary", "min-h-10")}>
            <Plus aria-hidden="true" />
            Ajouter un plat
          </Link>
          {category.items.length > 1 && (
            <Link href={`/app/${slug}/carte/order${query}`} className={buttonClass("ghost", "min-h-10 px-3")}>
              <ArrowUpDown aria-hidden="true" />
              Ordre
            </Link>
          )}
        </div>
      </div>
      {category.items.length === 0 ? (
        <Card className="text-sm text-muted">Aucun plat dans cette catégorie.</Card>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-[1.25rem] border border-line bg-surface shadow-card">
          {category.items.map((item) => (
            <DishRow
              key={item.id}
              slug={slug}
              item={item}
              photos={hasPhotos(category)}
              change={changes.get(item.id)?.kind}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function DishRow({
  slug,
  item,
  photos,
  change,
}: {
  slug: string;
  item: Item;
  photos: boolean;
  change?: Change["kind"];
}) {
  const badges: ReactNode[] = [];
  if (item.hidden) badges.push(<Badge key="hidden">Masqué</Badge>);
  if (change === "added")
    badges.push(
      <Badge key="added" tone="special">
        Nouveau
      </Badge>,
    );
  if (change === "edited")
    badges.push(
      <Badge key="edited" tone="pending">
        Modifié
      </Badge>,
    );
  return (
    <li id={item.id} className="scroll-mt-32">
      <Link
        href={`/app/${slug}/carte/item/${item.id}`}
        className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-2 sm:px-4"
      >
        {photos && (
          <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-surface-3 text-muted">
            {item.photo ? (
              // biome-ignore lint/performance/noImgElement: already the small version of the photo
              <img
                src={photoUrl(slug, item.photo.small)}
                alt=""
                loading="lazy"
                className={cx("size-full object-cover", item.hidden && "opacity-50 grayscale")}
              />
            ) : (
              <ImageIcon aria-hidden="true" className="size-5" />
            )}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={cx("block font-semibold", item.hidden ? "text-muted" : "text-ink")}>
            {item.name.fr}
          </span>
          {item.description && (
            <span className="block truncate text-sm text-muted">{item.description.fr}</span>
          )}
          {badges.length > 0 && <span className="mt-1 flex flex-wrap gap-1.5">{badges}</span>}
        </span>
        <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-ink-2">
          {item.prices.map((p) => (
            <span key={p.label?.fr ?? ""} className="block">
              {formatAmount(p.amount)}
            </span>
          ))}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted" />
      </Link>
    </li>
  );
}
