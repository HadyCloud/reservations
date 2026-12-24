import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Badge, Card, PageTitle } from "@/core/components/ui";
import { requireWebsite } from "@/modules/websites/access";
import { listChanges } from "@/modules/websites/changes";
import { PublicationBadge, publicationDate } from "@/modules/websites/components/publications";
import { getDraft, listPublications } from "@/modules/websites/repo";
import { restoreAction } from "../actions";
import { BackLink } from "../BackLink";

export const metadata = { title: "Historique" };

const LIMIT = 50;

export default async function HistoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { ctx, site } = await requireWebsite(slug);
  const [publications, draft] = await Promise.all([
    listPublications(ctx.db, site.id, { limit: LIMIT }),
    getDraft(ctx.db, site.id),
  ]);
  const unpublished = draft && listChanges(draft.base, draft.content).length > 0;
  const confirm = unpublished
    ? "Vos changements pas encore en ligne seront remplacés par cette version. Continuer ?"
    : undefined;
  const current = publications.find((p) => p.status === "live")?.id;
  const first = publications.length < LIMIT ? publications.at(-1) : undefined;

  return (
    <div className="mx-auto max-w-2xl">
      <BackLink slug={slug} />
      <PageTitle>Historique</PageTitle>
      {publications.length === 0 ? (
        <Card className="text-center text-ink-2">Aucune mise en ligne pour l&apos;instant.</Card>
      ) : (
        <>
          <p className="-mt-2 mb-4 text-sm text-muted">
            Revenir à une version prépare la carte d&apos;avant : vous vérifiez, puis vous publiez.
          </p>
          <ol className="space-y-3">
            {publications.map((p) => (
              <li key={p.id}>
                <Card className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-ink">{publicationDate(p.created_at)}</h2>
                    {p.id === current ? <PublicationBadge status="live" /> : null}
                    {p.status !== "live" && <PublicationBadge status={p.status} />}
                    {p.author && <span className="text-sm text-muted">{p.author}</span>}
                  </div>
                  <Summary lines={p.summary} />
                  {p.status === "live" && p.id !== current && (
                    <ActionForm action={restoreAction.bind(null, slug, p.id, false)}>
                      <SubmitButton
                        variant="secondary"
                        className="min-h-10"
                        pendingLabel="Préparation…"
                        confirm={confirm}
                      >
                        Revenir à cette version
                      </SubmitButton>
                    </ActionForm>
                  )}
                </Card>
              </li>
            ))}
            {first?.parent_sha && (
              <li>
                <Card className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-ink">Carte d&apos;origine</h2>
                    <Badge>Avant la première mise en ligne</Badge>
                  </div>
                  <ActionForm action={restoreAction.bind(null, slug, first.id, true)}>
                    <SubmitButton
                      variant="secondary"
                      className="min-h-10"
                      pendingLabel="Préparation…"
                      confirm={confirm}
                    >
                      Revenir à cette version
                    </SubmitButton>
                  </ActionForm>
                </Card>
              </li>
            )}
          </ol>
        </>
      )}
    </div>
  );
}

const SHOWN = 5;

function Summary({ lines }: { lines: string[] }) {
  const more = lines.slice(SHOWN);
  const items = (some: string[]) => some.map((line) => <li key={line}>{line}</li>);
  return (
    <div className="text-sm text-ink-2">
      <ul className="list-disc space-y-0.5 pl-5">{items(lines.slice(0, SHOWN))}</ul>
      {more.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer font-medium text-muted">
            {more.length} autre{more.length > 1 ? "s" : ""}
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{items(more)}</ul>
        </details>
      )}
    </div>
  );
}
