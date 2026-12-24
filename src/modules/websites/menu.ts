import { z } from "zod";
import { PHOTO_DIR } from "./photos";
import { formatAmount } from "./price";

/**
 * The menu of a website: the file content/carte.json of its repository. It is the contract between this platform,
 * which edits it, and the website, which reads it when it is built. The platform never writes any other file
 * than this one and the ones of PHOTO_DIR.
 */
export const MENU_PATH = "content/carte.json";
export const VERSION_PATH = `${PHOTO_DIR}/version.json`;

export const LIMITS = {
  name: 100,
  description: 500,
  label: 60,
  addons: 20,
  dishes: 150,
  /** Cents. */
  amount: 100_000,
} as const;

/**
 * A text of the menu: French, always there, and its translations by language ("en", "ar"…).
 * `stale` lists the translations of a former French text: the website shows the French instead.
 */
export type Text = { fr: string; stale?: string[]; [lang: string]: string | string[] | undefined };

const LANG = /^[a-z]{2}$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE = /^[\w-][\w./-]*\.(?:jpe?g|png|webp|avif)$/i;

/** Path of an image inside the repository. */
export const isImagePath = (path: string) =>
  IMAGE.test(path) && path.length <= 200 && !/(?:^|\/)\.{0,2}(?:\/|$)/.test(path);

const text = (max: number) =>
  z
    .object({ fr: z.string().min(1).max(max), stale: z.array(z.string().regex(LANG)).optional() })
    .catchall(z.string().min(1).max(max)) as unknown as z.ZodType<Text>;

const amount = z.int().min(1).max(LIMITS.amount);
const imagePath = z.string().refine(isImagePath, "not the path of an image");

const itemSchema = z.strictObject({
  /** Stays the same for the whole life of the dish, even when its name changes. */
  id: z.string().regex(ID).max(80),
  name: text(LIMITS.name),
  description: text(LIMITS.description).optional(),
  /** Empty: the price is not published. `label` ("XL · 36 cm", "En menu", "par personne") when one is needed. */
  prices: z.array(z.strictObject({ label: text(LIMITS.label).optional(), amount })).max(10),
  addons: z
    .array(z.strictObject({ name: text(LIMITS.name), amount }))
    .max(LIMITS.addons)
    .optional(),
  /** Keys of the menu's `tags`. */
  tags: z.array(z.string()).optional(),
  /** Paths in the repository, 480 px and 1280 px wide or high at most. */
  photo: z.strictObject({ small: imagePath, large: imagePath }).optional(),
  /** Not shown on the website (sold out). */
  hidden: z.boolean().optional(),
  /** Shown on the home page: the restaurateur can neither hide nor delete it. */
  featured: z.boolean().optional(),
  /** What only this website needs. The platform keeps it untouched. */
  site: z.record(z.string(), z.unknown()).optional(),
});

const categorySchema = z.strictObject({
  id: z.string().regex(ID).max(80),
  name: text(LIMITS.name),
  /** false: the website shows a plain list (drinks…). New dishes need no photo and no description there. */
  photos: z.boolean().optional(),
  /** Price lines of a new dish ("L · 30 cm", "XL · 36 cm"). Without it, a single price. */
  priceLabels: z.array(text(LIMITS.label)).max(10).optional(),
  site: z.record(z.string(), z.unknown()).optional(),
  items: z.array(itemSchema).max(LIMITS.dishes),
});

const menuSchema = z
  .strictObject({
    version: z.literal(1),
    /** French first, then the other languages of the website. */
    languages: z.array(z.string().regex(LANG)).min(1).max(8),
    /** Marks a dish can carry on this website ("Végétarien", "Sans gluten", "Nouveau"…): key → French name. */
    tags: z.record(z.string(), z.string().min(1).max(40)).optional(),
    site: z.record(z.string(), z.unknown()).optional(),
    categories: z.array(categorySchema).min(1).max(60),
  })
  .superRefine((menu, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    if (menu.languages[0] !== "fr") issue("languages must start with fr");
    const twice = (ids: string[]) => ids.find((id, i) => ids.indexOf(id) !== i);
    const category = twice(menu.categories.map((c) => c.id));
    if (category) issue(`two categories have the id "${category}"`);
    const items = menu.categories.flatMap((c) => c.items);
    const dish = twice(items.map((i) => i.id));
    if (dish) issue(`two dishes have the id "${dish}"`);
    for (const item of items) {
      const unknown = item.tags?.find((tag) => !menu.tags?.[tag]);
      if (unknown) issue(`dish "${item.id}": unknown tag "${unknown}"`);
    }
    mapTexts(menu, ({ text, where }) => {
      const unknown = translationsOf(text).find(([lang]) => !menu.languages.includes(lang));
      if (unknown) issue(`"${where}": the website has no language "${unknown[0]}"`);
      const gone = text.stale?.find((lang) => typeof text[lang] !== "string");
      if (gone) issue(`"${where}": stale translation "${gone}" is missing`);
      return text;
    });
  });

export type Item = z.infer<typeof itemSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Menu = z.infer<typeof menuSchema>;
export type Price = Item["prices"][number];
export type Addon = NonNullable<Item["addons"]>[number];
export type Photo = NonNullable<Item["photo"]>;

/** Reads the file of a repository. The error is meant for the platform admin. */
export function parseMenu(json: string): { ok: true; menu: Menu } | { ok: false; error: string } {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (e) {
    return { ok: false, error: `JSON illisible : ${e instanceof Error ? e.message : e}` };
  }
  const result = menuSchema.safeParse(data);
  if (result.success) return { ok: true, menu: tidy(result.data) };
  const issue = result.error.issues[0];
  return { ok: false, error: [issue?.path.join("."), issue?.message].filter(Boolean).join(" : ") };
}

/** The file to commit. */
export function serializeMenu(menu: Menu): string {
  return `${JSON.stringify(tidy(menu), null, 2)}\n`;
}

/** The same menu for the database: equal menus give equal text. */
export const compactMenu = (menu: Menu): string => JSON.stringify(tidy(menu));

/** The translations of a text, up to date or not. */
export function translationsOf(text: Text): [lang: string, value: string][] {
  return Object.entries(text).filter(
    (entry): entry is [string, string] => entry[0] !== "fr" && typeof entry[1] === "string",
  );
}

export type TextKind = "category" | "label" | "name" | "description" | "addon";
export type TextRef = { kind: TextKind; where: string; text: Text };

/** Applies `change` to every text of the menu, in the order of the menu. */
export function mapTexts(menu: Menu, change: (ref: TextRef) => Text): Menu {
  return {
    ...menu,
    categories: menu.categories.map((c) => ({
      ...c,
      name: change({ kind: "category", where: c.name.fr, text: c.name }),
      ...(c.priceLabels && {
        priceLabels: c.priceLabels.map((label) => change({ kind: "label", where: c.name.fr, text: label })),
      }),
      items: c.items.map((item) => {
        const where = item.name.fr;
        return {
          ...item,
          name: change({ kind: "name", where, text: item.name }),
          ...(item.description && {
            description: change({ kind: "description", where, text: item.description }),
          }),
          prices: item.prices.map((p) =>
            p.label ? { ...p, label: change({ kind: "label", where, text: p.label }) } : p,
          ),
          ...(item.addons && {
            addons: item.addons.map((a) => ({ ...a, name: change({ kind: "addon", where, text: a.name }) })),
          }),
        };
      }),
    })),
  };
}

/** Same keys in the same order, nothing empty: equal menus give equal JSON, and a commit shows only real changes. */
function tidy(menu: Menu): Menu {
  const { languages, tags, site } = menu;
  const tagOrder = Object.keys(tags ?? {});
  const texts = mapTexts(menu, ({ text }) => tidyText(text, languages));
  return {
    version: 1,
    languages,
    ...(tagOrder.length && { tags }),
    ...(site && { site }),
    categories: texts.categories.map((c) => ({
      id: c.id,
      name: c.name,
      ...(c.photos === false && { photos: false }),
      ...(c.priceLabels?.length && { priceLabels: c.priceLabels }),
      ...(c.site && { site: c.site }),
      items: c.items.map((i) => ({
        id: i.id,
        name: i.name,
        ...(i.description && { description: i.description }),
        prices: i.prices.map((p) => ({ ...(p.label && { label: p.label }), amount: p.amount })),
        ...(i.addons?.length && { addons: i.addons.map((a) => ({ name: a.name, amount: a.amount })) }),
        ...(i.tags?.length && { tags: tagOrder.filter((tag) => i.tags?.includes(tag)) }),
        ...(i.photo && { photo: { small: i.photo.small, large: i.photo.large } }),
        ...(i.hidden && { hidden: true }),
        ...(i.featured && { featured: true }),
        ...(i.site && { site: i.site }),
      })),
    })),
  };
}

function tidyText(text: Text, languages: string[]): Text {
  const clean: Text = { fr: text.fr };
  for (const lang of languages) if (lang !== "fr" && text[lang]) clean[lang] = text[lang];
  const stale = languages.filter((lang) => text.stale?.includes(lang) && clean[lang]);
  if (stale.length) clean.stale = stale;
  return clean;
}

/** Whether the website shows photos in this category. */
export const hasPhotos = (category: Category) => category.photos !== false;

export function findCategory(menu: Menu, id: string): Category | undefined {
  return menu.categories.find((c) => c.id === id);
}

export function findItem(menu: Menu, id: string): { item: Item; category: Category } | null {
  for (const category of menu.categories) {
    const item = category.items.find((i) => i.id === id);
    if (item) return { item, category };
  }
  return null;
}

/** "8 €", "L · 30 cm 8,90 € · XL · 36 cm 15 €". Empty when the price is not published. */
export function pricesText(prices: Price[]): string {
  return prices
    .map((p) => (p.label ? `${p.label.fr}\u00a0: ${formatAmount(p.amount)}` : formatAmount(p.amount)))
    .join(", ");
}
