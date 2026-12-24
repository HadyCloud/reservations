import { type Menu, mapTexts, type Text, type TextKind, translationsOf } from "./menu";

/**
 * Texts to translate. The restaurateur writes in French only: a new text has no translation, and a changed one
 * keeps its former translations aside (`stale`). In both cases the website shows the French meanwhile.
 */

export type TranslationTask = {
  kind: TextKind;
  fr: string;
  /** Dishes or categories where this text is used. */
  where: string[];
  languages: {
    lang: string;
    /** "former": translation of the previous French text. "known": the same French text, translated elsewhere. */
    suggestion?: { value: string; from: "former" | "known" };
  }[];
};

const upToDate = (text: Text, lang: string) =>
  typeof text[lang] === "string" && !text.stale?.includes(lang) ? (text[lang] as string) : null;

/** The same French text is translated once, however many dishes use it ("L · 30 cm", an extra…). */
export function translationTasks(menu: Menu): TranslationTask[] {
  const known = new Map<string, string>();
  const tasks = new Map<string, TranslationTask>();
  mapTexts(menu, ({ text }) => {
    for (const [lang, value] of translationsOf(text)) {
      if (upToDate(text, lang)) known.set(`${lang}:${text.fr}`, value);
    }
    return text;
  });
  mapTexts(menu, ({ kind, where, text }) => {
    const missing = menu.languages.filter((lang) => lang !== "fr" && !upToDate(text, lang));
    if (!missing.length) return text;
    const key = `${kind}:${text.fr}`;
    const task = tasks.get(key) ?? { kind, fr: text.fr, where: [], languages: [] };
    if (!task.where.includes(where)) task.where.push(where);
    for (const lang of missing) {
      if (task.languages.some((l) => l.lang === lang)) continue;
      const elsewhere = known.get(`${lang}:${text.fr}`);
      const former = text[lang] as string | undefined;
      task.languages.push({
        lang,
        ...(elsewhere
          ? { suggestion: { value: elsewhere, from: "known" } }
          : former && { suggestion: { value: former, from: "former" } }),
      });
    }
    tasks.set(key, task);
    return text;
  });
  return [...tasks.values()];
}

export type Translation = { kind: TextKind; fr: string; lang: string; value: string };

/** Fills in the missing or outdated translations. Ignores a text that changed since the page was opened. */
export function applyTranslations(menu: Menu, translations: Translation[]): { menu: Menu; applied: number } {
  const values = new Map(translations.map((t) => [`${t.kind}:${t.lang}:${t.fr}`, t.value]));
  const applied = new Set<string>();
  const result = mapTexts(menu, ({ kind, text }) => {
    let next = text;
    for (const lang of menu.languages) {
      const key = `${kind}:${lang}:${text.fr}`;
      const value = values.get(key);
      if (!value || lang === "fr" || upToDate(text, lang)) continue;
      next = { ...next, [lang]: value, stale: next.stale?.filter((l) => l !== lang) };
      applied.add(key);
    }
    return next;
  });
  return { menu: result, applied: applied.size };
}
