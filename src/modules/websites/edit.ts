import { randomCode } from "@/core/crypto";
import { slugify } from "@/core/validation";
import { withFrench } from "./changes";
import {
  type Category,
  findCategory,
  findItem,
  hasPhotos,
  type Item,
  LIMITS,
  type Menu,
  type Price,
  type Text,
} from "./menu";
import { photoPaths } from "./photos";
import { parseAmount, priceLines } from "./price";

/** Changes the restaurateur makes to the draft. Pure functions: each one returns a new menu. */

/** What the dish form sends. */
export type DishInput = {
  name: string;
  description: string;
  category: string;
  /** One line per price; `label` is its French name ("" for a single price). */
  prices: { label: string; value: string }[];
  /** `from`: position of the extra in the current dish, null for a new one. */
  addons: { from: number | null; name: string; price: string }[];
  tags: string[];
  /** Id of a photo just sent, or null to keep the current one. */
  photo: string | null;
};

type Result = { ok: true; menu: Menu; id: string } | { ok: false; message: string };
const refuse = (message: string) => ({ ok: false as const, message });

/** On one line, without double spaces. */
const clean = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * Creates (`id` null) or changes a dish. A new dish needs everything the website shows: name, price, and photo and
 * description except in plain lists. An existing one can stay as incomplete as it was, never become more so.
 */
export function saveDish(base: Menu, draft: Menu, id: string | null, input: DishInput): Result {
  const place = id ? findItem(draft, id) : null;
  if (id && !place) return refuse("Ce plat n'existe plus : revenez à la liste.");
  const current = place?.item ?? null;
  const category = findCategory(draft, input.category);
  if (!category) return refuse("Choisissez une catégorie.");
  if (!current && category.items.length >= LIMITS.dishes) return refuse("Cette catégorie est pleine.");
  const complete = hasPhotos(category);

  const name = clean(input.name);
  if (!name) return refuse("Donnez un nom au plat.");
  if (name.length > LIMITS.name) return refuse(`Nom trop long (${LIMITS.name} caractères maximum).`);
  const description = clean(input.description);
  if (!description && complete && (!current || current.description)) {
    return refuse("Ajoutez une description.");
  }
  if (description.length > LIMITS.description) {
    return refuse(`Description trop longue (${LIMITS.description} caractères maximum).`);
  }

  const lines = [place?.category ?? category, category].flatMap((c) => priceLines(c, current));
  const prices = readPrices(input, lines);
  if (!prices.ok) return prices;
  if (!prices.value.length && (!current || current.prices.length)) return refuse("Indiquez un prix.");
  const addons = readAddons(input, current);
  if (!addons.ok) return addons;

  if (complete && !current && !input.photo) return refuse("Ajoutez une photo du plat.");
  const itemId = current?.id ?? newDishId(name);
  const published = findItem(base, itemId)?.item;
  // Back to the published French text: its translations are right again.
  const text = (now: Text | undefined, before: Text | undefined, fr: string) =>
    before?.fr === fr ? before : withFrench(now, fr);
  const item: Item = {
    ...current,
    id: itemId,
    name: text(current?.name, published?.name, name),
    description: description ? text(current?.description, published?.description, description) : undefined,
    prices: prices.value,
    addons: addons.value,
    tags: Object.keys(draft.tags ?? {}).filter((tag) => input.tags.includes(tag)),
    ...(input.photo && { photo: photoPaths(itemId, input.photo) }),
  };

  const stays = place?.category.id === category.id;
  const categories = draft.categories.map((c) => {
    if (stays) return { ...c, items: c.items.map((i) => (i.id === itemId ? item : i)) };
    const others = c.items.filter((i) => i.id !== itemId);
    return { ...c, items: c.id === category.id ? [...others, item] : others };
  });
  return { ok: true, menu: { ...draft, categories }, id: itemId };
}

type Read<T> = { ok: true; value: T } | { ok: false; message: string };

function readPrices(input: DishInput, lines: { label?: Text }[]): Read<Price[]> {
  const prices: Price[] = [];
  for (const { label, value } of input.prices) {
    if (!value.trim()) continue;
    const line = lines.find((l) => (l.label?.fr ?? "") === label);
    if (!line) return refuse("La carte a changé entre-temps : rechargez la page.");
    const amount = parseAmount(value);
    if (!amount || amount > LIMITS.amount) return refuse(`Prix invalide : « ${value} » (exemple : 8,50).`);
    prices.push({ ...(line.label && { label: line.label }), amount });
  }
  return { ok: true, value: prices };
}

function readAddons(input: DishInput, current: Item | null): Read<Item["addons"]> {
  const addons: NonNullable<Item["addons"]> = [];
  for (const line of input.addons) {
    const name = clean(line.name);
    if (!name && !line.price.trim()) continue;
    if (!name) return refuse("Donnez un nom à chaque supplément.");
    if (name.length > LIMITS.name) return refuse(`Nom de supplément trop long : « ${name} ».`);
    const amount = parseAmount(line.price);
    if (!amount || amount > LIMITS.amount) return refuse(`Indiquez le prix du supplément « ${name} ».`);
    if (addons.some((a) => a.name.fr === name)) return refuse(`Le supplément « ${name} » est en double.`);
    const from = line.from === null ? undefined : current?.addons?.[line.from];
    addons.push({ name: withFrench(from?.name, name), amount });
  }
  if (addons.length > LIMITS.addons) return refuse(`${LIMITS.addons} suppléments au maximum.`);
  return { ok: true, value: addons };
}

/** "Houmous maison" → "houmous-maison-k3f9". The ending is random: a deleted dish never comes back by mistake. */
const newDishId = (name: string) => `${slugify(name) || "plat"}-${randomCode(4)}`;

const onItems = (menu: Menu, change: (items: Item[], category: Category) => Item[]): Menu => ({
  ...menu,
  categories: menu.categories.map((c) => ({ ...c, items: change(c.items, c) })),
});

export const setHidden = (menu: Menu, id: string, hidden: boolean): Menu =>
  onItems(menu, (items) => items.map((i) => (i.id === id ? { ...i, hidden } : i)));

export const removeDish = (menu: Menu, id: string): Menu =>
  onItems(menu, (items) => items.filter((i) => i.id !== id));

/** `ids`: the dishes of the category in their new order. Null when the list is not the same any more. */
export function reorder(menu: Menu, categoryId: string, ids: string[]): Menu | null {
  const items = findCategory(menu, categoryId)?.items;
  const sorted = ids.flatMap((id) => items?.find((i) => i.id === id) ?? []);
  if (!items || new Set(ids).size !== ids.length || sorted.length !== items.length) return null;
  return onItems(menu, (current, c) => (c.id === categoryId ? sorted : current));
}
