# The menu file of a website

A website reads its menu from `content/carte.json`, in its own repository, when it is built. The restaurateur changes
the dishes in *Ma carte*, the admin translates them; each publication is one commit, so Cloudflare builds the website
again. This page is for whoever makes the website: the file, what its pages must cope with, and the steps that make a
new website editable from its first day.

The platform owns the format (`src/modules/websites/menu.ts`) and refuses a file with anything else in it.

## The file

```json
{
  "version": 1,
  "languages": ["fr", "en"],
  "tags": { "vegetarien": "Végétarien", "epice": "Épicé" },
  "categories": [
    {
      "id": "mezzes",
      "name": { "fr": "Mezzés", "en": "Mezze" },
      "items": [
        {
          "id": "houmous",
          "name": { "fr": "Houmous", "en": "Hummus" },
          "description": { "fr": "Pois chiches, tahini, citron", "en": "Chickpeas and tahini", "stale": ["en"] },
          "prices": [{ "amount": 650 }],
          "addons": [{ "name": { "fr": "Pain", "en": "Bread" }, "amount": 100 }],
          "tags": ["vegetarien"],
          "photo": { "small": "public/images/houmous-480.jpg", "large": "public/images/houmous-1280.jpg" },
          "featured": true
        },
        {
          "id": "falafels",
          "name": { "fr": "Falafels", "en": "Falafel" },
          "description": { "fr": "Fèves, pois chiches, herbes", "en": "Beans, chickpeas, herbs" },
          "prices": [],
          "hidden": true
        }
      ]
    },
    {
      "id": "grillades",
      "name": { "fr": "Grillades", "en": "Grill" },
      "priceLabels": [{ "fr": "Seul", "en": "On its own" }, { "fr": "En menu", "en": "As a meal" }],
      "items": [
        {
          "id": "chich-taouk",
          "name": { "fr": "Chich taouk", "en": "Shish taouk" },
          "description": { "fr": "Poulet mariné, ail", "en": "Marinated chicken, garlic" },
          "prices": [
            { "label": { "fr": "Seul", "en": "On its own" }, "amount": 1250 },
            { "label": { "fr": "En menu", "en": "As a meal" }, "amount": 1600 }
          ]
        }
      ]
    },
    {
      "id": "boissons",
      "name": { "fr": "Boissons", "en": "Drinks" },
      "photos": false,
      "site": { "icon": "glass" },
      "items": [{ "id": "ayran", "name": { "fr": "Ayran", "en": "Ayran" }, "prices": [{ "amount": 300 }] }]
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `languages` | French, then the other languages of the website |
| `tags` | The marks a dish can carry: key → French name. The restaurateur ticks them; the website translates them |
| A text | French, and its translations. `stale`: the languages whose translation is the one of a former French text |
| `id` | Lower case, digits and hyphens. Never changes, even when the name does |
| `photos: false` | A category without photos (drinks): a new dish there needs neither photo nor description |
| `priceLabels` | The price lines offered for a new dish. Without it, a single price |
| `prices` | In cents. `[]` when the price is not published. With several, each one has its `label`; a single price can have one too, as a note ("par personne") |
| `addons` | What the customer can add to this dish by paying more |
| `photo` | Paths in the repository, 480 and 1280 px at most on the longest side |
| `hidden` | Sold out |
| `featured` | Shown on the home page: the restaurateur can change it, but neither hide nor delete it |
| `site` | On the menu, a category or a dish: what only this website needs (an icon, a layout). The platform keeps it untouched |

## What the pages must cope with

The restaurateur publishes on their own, so the pages must hold whatever comes:

1. **A file that is not valid stops the build**, and so does a photo that does not exist. The website online then stays
   as it is, and the platform shows the failure.
2. **Dishes come and go.** Those with `hidden` and the categories left without dishes are not shown. A dish can move
   from a category with photos to one without, or the other way round.
3. **Any dish can have** no price, one or several with their labels, extras, no photo. Names go up to 100 characters,
   descriptions 500, labels 60. On a phone, prices that do not fit go under the name instead of squeezing it.
4. **Photos have any shape**, wide, square or tall, light or dark. They fill the frame the page gives them
   (`object-fit: cover`), and a name written over one stays readable.
5. **French shows until the translation is ready**, marked as French (`<MenuText>` below). In a page in Arabic, each
   price goes in its own `<bdi>`: otherwise a French label mixes with the amounts.
6. **Nothing is written twice**: the home page (`featured`), the counters and the data for Google (JSON-LD, with `<`
   escaped) all read this file.
7. **Tests use a menu of their own.** One that names a real dish breaks the day the restaurateur removes it.

## The code to start from

[`carte-schema.ts`](carte-schema.ts) is a model of the reader, tested here against the format. In a Next.js website,
copy it to `src/content/` and add these files.

`src/content/carte.ts`, what the pages import:

```ts
import file from "../../content/carte.json" with { type: "json" };
import { carteSchema } from "./carte-schema";

export const { categories } = carteSchema.parse(file);
export const homeDishes = categories.flatMap((c) => c.items).filter((dish) => dish.featured);
```

`src/components/MenuText.tsx`:

```tsx
import { menuText, type Text } from "@/content/carte-schema";

export function MenuText({ text, lang }: { text: Text; lang: string }) {
  if (text[lang]) return text[lang];
  return (
    <span lang="fr" dir="ltr">
      {menuText(text, lang)}
    </span>
  );
}
```

`scripts/check-carte.ts`, with `"build": "node scripts/check-carte.ts && next build"` (Node 22.18 or later):

```ts
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { carteSchema } from "../src/content/carte-schema.ts";

const carte = carteSchema.safeParse(JSON.parse(readFileSync("content/carte.json", "utf8")));
const dishes = carte.data?.categories.flatMap((c) => c.items) ?? [];
const photos = dishes.flatMap(({ photo }) => (photo ? [`public${photo.small}`, `public${photo.large}`] : []));
const missing = photos.filter((path) => !existsSync(path));
if (carte.error || missing.length) {
  console.error("content/carte.json:", carte.error ? z.prettifyError(carte.error) : `no file ${missing.join(", ")}`);
  process.exit(1);
}
```

`public/_headers`: a new photo always has a new name, so browsers can keep it. They must not keep `version.json`, next
to the photos: the platform reads it to know what is online.

```
/carte-photos/*.jpg
  Cache-Control: public, max-age=31536000, immutable
```

Whole websites to look at: `maison` and `phoeniciarestaurant` (Next.js), `route961` and `lamagiedeparis` (TanStack
Start, where `vite.config.ts` runs the check), `zaatarlille` (Vite), `phoeniciapizzeria` (pages written by a Node
script).

## A new website

1. Write `content/carte.json` with the restaurant's menu, then check it from this repository:
   ```bash
   CARTE=../new-website/content/carte.json pnpm test carte
   ```
2. Start from the code above, and build the pages on a menu that has everything listed in *What the pages must cope
   with*. Look at them in every language, on a phone and on a computer.
3. Connect the Worker to the repository: Cloudflare → the Worker → Settings → Builds. Every commit on the branch it
   deploys must put the website online, and that branch must accept commits made without a pull request. Give
   `wrangler.jsonc` the `name` of the Worker and a `previews` block, even empty: without them, the builds of the
   other branches (`wrangler preview`) can fail.
4. Add the website to the platform: *Adding a website*, in the [README](../README.md).

## A website that already has its menu in the code

1. Write `content/carte.json` by running the code of the menu, never by hand.
2. Change the pages, then compare all of them before and after, in every language, on a phone and on a computer: they
   must be the same.
3. Try a changed menu, then a few files that are not valid: each one must stop the build.

## Changing the format

Each website has its own reader, so the format only grows. A new field is optional, and the websites ignore it until
they need it. The platform refuses the fields it does not know: it is deployed first. What a single website needs goes
in `site`.
