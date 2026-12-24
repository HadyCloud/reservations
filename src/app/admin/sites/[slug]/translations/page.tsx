import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePlatformAdmin } from "@/core/auth";
import { getClientBySlug } from "@/core/clients";
import { ActionForm, SubmitButton } from "@/core/components/forms";
import { Card, Notice, PageTitle } from "@/core/components/ui";
import { db } from "@/core/env";
import { siteContext } from "@/modules/websites/access";
import { TranslationField } from "@/modules/websites/components/TranslationField";
import type { TextKind } from "@/modules/websites/menu";
import { openDraft } from "@/modules/websites/publish";
import { getWebsiteByClient } from "@/modules/websites/repo";
import { translationTasks } from "@/modules/websites/translations";
import { publishTranslationsAction } from "../../actions";

export const metadata = { title: "À traduire" };

const KIND: Record<TextKind, string> = {
  category: "Catégorie",
  label: "Prix",
  name: "Nom",
  description: "Description",
  addon: "Supplément",
};
const languageNames = new Intl.DisplayNames("fr", { type: "language" });

export default async function TranslationsPage({ params }: { params: Promise<{ slug: string }> }) {
  await requirePlatformAdmin();
  const { slug } = await params;
  const client = await getClientBySlug(db(), slug);
  const site = client && (await getWebsiteByClient(db(), client.id));
  if (!client || !site?.repo) notFound();
  const { draft, problem } = await openDraft(await siteContext(site), { force: true });
  const tasks = draft ? translationTasks(draft.base) : [];
  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href={`/admin/sites/${slug}`}
        className="mb-3 inline-flex items-center gap-1 text-sm font-medium text-muted underline-offset-4 hover:text-ink hover:underline"
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
        {client.name}
      </Link>
      <PageTitle>À traduire</PageTitle>
      {problem && <Notice tone="error">{problem}</Notice>}
      {!problem && tasks.length === 0 && (
        <Card className="text-center text-ink-2">Toute la carte est traduite.</Card>
      )}
      {tasks.length > 0 && (
        <ActionForm action={publishTranslationsAction.bind(null, slug)} className="space-y-4">
          <p className="-mt-2 text-sm text-muted">
            Ces textes s&apos;affichent en français dans toutes les langues du site. Laissez vides ceux que
            vous traduirez plus tard.
          </p>
          {tasks.map((task) => (
            <Card key={`${task.kind}-${task.fr}`}>
              <fieldset className="space-y-3">
                <legend>
                  <span className="block text-xs text-muted">
                    {KIND[task.kind]}
                    {task.kind !== "name" && task.kind !== "category" && ` · ${task.where.join(", ")}`}
                  </span>
                  <span className="font-semibold text-ink">{task.fr}</span>
                </legend>
                {task.languages.map(({ lang, suggestion }) => (
                  <TranslationField
                    key={lang}
                    task={{ kind: task.kind, fr: task.fr }}
                    lang={lang}
                    language={languageNames.of(lang) ?? lang}
                    suggestion={suggestion}
                  />
                ))}
              </fieldset>
            </Card>
          ))}
          <SubmitButton pendingLabel="Mise en ligne…">Publier les traductions</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
