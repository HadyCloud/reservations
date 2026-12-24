/**
 * Model for a new website: copy this file there (src/content/carte-schema.ts), then change what its pages need.
 * See carte.md, next to it.
 *
 * The menu, as written in content/carte.json. The restaurateur changes that file from "Ma carte" on locabey.com
 * (repo HadyCloud/reservations, which owns the format): each publication there is a commit here. This schema checks
 * the file when the website is built, and turns it into what the pages show.
 */
import { z } from "zod";

/** Marks the pages can show, translated with their other texts. The file lists in `tags` those a dish can carry. */
const TAGS = ["vegetarien", "epice"] as const;

/** French, and the translations that are up to date. */
export type Text = { fr: string; [lang: string]: string | undefined };

/** On a page in another language, this French is marked as such: <MenuText>, in carte.md. */
export const menuText = (text: Text, lang: string): string => text[lang] ?? text.fr;

const words = z.string().trim().min(1);

const text = z
  .object({
    fr: words,
    /** Languages whose translation is the one of a former French text. */
    stale: z.array(z.string()).default([]),
  })
  .catchall(words)
  .transform(({ stale, ...texts }): Text => {
    const current = Object.entries(texts).filter(([lang]) => !stale.includes(lang));
    return { ...Object.fromEntries(current), fr: texts.fr };
  });

const id = z.string().regex(/^[a-z0-9-]+$/);

/** In cents. */
const amount = z.int().positive();

/** From a path in the repository to an address on the website. */
const photo = z
  .string()
  .startsWith("public/")
  .transform((path) => path.slice("public".length));

const dishSchema = z.object({
  id,
  name: text,
  description: text.optional(),
  /** None: the price is not published. One, sometimes with a note ("par personne"). Several, each with its label. */
  prices: z.array(z.object({ label: text.optional(), amount })),
  addons: z.array(z.object({ name: text, amount })).default([]),
  tags: z.array(z.enum(TAGS)).default([]),
  photo: z.object({ small: photo, large: photo }).optional(),
  /** Sold out: not shown. */
  hidden: z.boolean().default(false),
  /** Shown on the home page. */
  featured: z.boolean().default(false),
});

const categorySchema = z.object({
  id,
  name: text,
  /** false: a list without photos. */
  photos: z.boolean().default(true),
  // What only this website needs goes in `site`, on a category, a dish or the whole menu:
  // site: z.object({ icon: z.enum(["leaf", "glass"]) }),
  items: z.array(dishSchema),
});

export const carteSchema = z
  .object({
    version: z.literal(1),
    tags: z.partialRecord(z.enum(TAGS), z.string()).optional(),
    categories: z.array(categorySchema).min(1),
  })
  .superRefine(({ categories }, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const dishes = categories.flatMap((c) => c.items);
    const ids = dishes.map((d) => d.id);
    const twice = ids.find((x, i) => ids.indexOf(x) !== i);
    if (twice) issue(`two dishes have the id "${twice}"`);
    for (const { id, featured, photo, hidden } of dishes)
      if (featured && (!photo || hidden))
        issue(`"${id}" is on the home page: it needs a photo and cannot be hidden`);
  })
  .transform(({ categories }) => ({
    categories: categories
      .map((c) => ({ ...c, items: c.items.filter((d) => !d.hidden) }))
      .filter((c) => c.items.length > 0),
  }));

export type Carte = z.output<typeof carteSchema>;
export type Category = Carte["categories"][number];
export type Dish = Category["items"][number];
