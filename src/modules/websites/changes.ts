import { type Addon, type Category, type Item, type Menu, type Price, pricesText, type Text } from "./menu";
import { formatAmount } from "./price";

/** What differs between two versions of a menu, in words the restaurateur understands. Pure functions. */

export type Place = { item: Item; category: Category };

/** Every dish by id, with its category. */
export function places(menu: Menu): Map<string, Place> {
  return new Map(
    menu.categories.flatMap((category) => category.items.map((item) => [item.id, { item, category }])),
  );
}

export type Change = {
  kind: "added" | "removed" | "edited" | "order";
  /** Dish, or category for "order". */
  id: string;
  name: string;
  category: string;
  details: string[];
  /** Prices that move by more than half: the restaurateur confirms them before they go online. */
  jumps: string[];
};

/** The changes that turn `base` into `next`, in the order of the menu. */
export function listChanges(base: Menu, next: Menu): Change[] {
  const before = places(base);
  const after = places(next);
  const changes: Change[] = [];
  for (const category of next.categories) {
    for (const item of category.items) {
      const was = before.get(item.id);
      const common = { id: item.id, name: item.name.fr, category: category.name.fr };
      if (!was) {
        const details = [pricesText(item.prices)].filter(Boolean);
        changes.push({ kind: "added", ...common, details, jumps: [] });
        continue;
      }
      const details = itemDetails(base, was, { item, category });
      if (details.length) {
        changes.push({ kind: "edited", ...common, details, jumps: priceJumps(was.item.prices, item.prices) });
      }
    }
    if (orderChanged(base, category)) {
      const name = category.name.fr;
      changes.push({ kind: "order", id: category.id, name, category: name, details: [], jumps: [] });
    }
  }
  for (const [id, { item, category }] of before) {
    if (after.has(id)) continue;
    const common = { id, name: item.name.fr, category: category.name.fr };
    changes.push({ kind: "removed", ...common, details: [], jumps: [] });
  }
  return changes;
}

/** One line per change, for the commit message and the history. */
export function changeSentence(change: Change): string {
  switch (change.kind) {
    case "added":
      return [`Nouveau plat : ${change.name}`, ...change.details].join(", ");
    case "removed":
      return `Plat supprimé : ${change.name}`;
    case "order":
      return `Ordre changé dans ${change.name}`;
    case "edited":
      return `${change.name} : ${change.details.join(", ")}`;
  }
}

function itemDetails(base: Menu, was: Place, now: Place): string[] {
  const [a, b] = [was.item, now.item];
  const details: string[] = [];
  if (a.name.fr !== b.name.fr) details.push(`nom « ${a.name.fr} » → « ${b.name.fr} »`);
  if (a.description?.fr !== b.description?.fr) {
    const verb = !a.description ? "ajoutée" : b.description ? "modifiée" : "supprimée";
    details.push(`description ${verb}`);
  }
  details.push(...lineDetails("prix", a.prices.map(priceLine), b.prices.map(priceLine)));
  const [addonsA, addonsB] = [a.addons ?? [], b.addons ?? []];
  details.push(...lineDetails("supplément", addonsA.map(addonLine), addonsB.map(addonLine)));
  if (a.photo?.large !== b.photo?.large) {
    details.push(!a.photo ? "photo ajoutée" : b.photo ? "photo changée" : "photo supprimée");
  }
  if (Boolean(a.hidden) !== Boolean(b.hidden)) details.push(b.hidden ? "masqué" : "de nouveau visible");
  for (const [tag, name] of Object.entries(base.tags ?? {})) {
    const [had, has] = [a.tags?.includes(tag), b.tags?.includes(tag)];
    if (!had && has) details.push(`mention « ${name} » ajoutée`);
    if (had && !has) details.push(`mention « ${name} » retirée`);
  }
  if (was.category.id !== now.category.id) details.push(`déplacé dans ${now.category.name.fr}`);
  // Only possible when going back to an older version: the rest of the dish is not editable here.
  if (!details.length && JSON.stringify(a) !== JSON.stringify(b)) details.push("traductions ou réglages");
  return details;
}

type Line = { name: string; amount: number };
const priceLine = (p: Price): Line => ({ name: p.label?.fr ?? "", amount: p.amount });
const addonLine = (a: Addon): Line => ({ name: a.name.fr, amount: a.amount });

/** Prices or extras, matched by their French name. */
function lineDetails(what: string, before: Line[], after: Line[]): string[] {
  const label = (line: Line) => [what, line.name].filter(Boolean).join(" ");
  const details: string[] = [];
  for (const line of after) {
    const was = before.find((l) => l.name === line.name);
    if (!was) details.push(`${label(line)} ajouté (${formatAmount(line.amount)})`);
    else if (was.amount !== line.amount) {
      details.push(`${label(line)} ${formatAmount(was.amount)} → ${formatAmount(line.amount)}`);
    }
  }
  for (const line of before) {
    if (!after.some((l) => l.name === line.name)) details.push(`${label(line)} supprimé`);
  }
  return details;
}

/** Prices multiplied or divided a lot are often a typing mistake (85 € for 8,50 €). */
function priceJumps(before: Price[], after: Price[]): string[] {
  return after.flatMap(({ label, amount }) => {
    const was = before.find((p) => p.label?.fr === label?.fr)?.amount;
    if (!was || Math.abs(amount - was) <= was / 2) return [];
    const change = `${formatAmount(was)} → ${formatAmount(amount)}`;
    return [label ? `${label.fr}\u00a0: ${change}` : change];
  });
}

const idsOf = (category: Category | undefined) => category?.items.map((i) => i.id) ?? [];

/** Whether the dishes that were already in this category are now in another order. */
function orderChanged(base: Menu, category: Category): boolean {
  const before = idsOf(base.categories.find((c) => c.id === category.id));
  const after = idsOf(category);
  return !sameOrder(before, after);
}

function sameOrder(before: string[], after: string[]): boolean {
  const kept = before.filter((id) => after.includes(id));
  const common = after.filter((id) => before.includes(id));
  return kept.every((id, i) => id === common[i]);
}

/** Puts `id` back into `sequence`, after the closest dish that preceded it in `reference`. */
function insertNear(sequence: string[], id: string, reference: string[]): string[] {
  for (let i = reference.indexOf(id) - 1; i >= 0; i--) {
    const at = sequence.indexOf(reference[i] ?? "");
    if (at >= 0) return sequence.toSpliced(at + 1, 0, id);
  }
  return [id, ...sequence];
}

/** Puts one dish back as it was in `base` (or removes it, if it is new), or a category back in its order. */
export function revertChange(base: Menu, draft: Menu, change: Pick<Change, "kind" | "id">): Menu {
  if (change.kind === "order") {
    const reference = idsOf(base.categories.find((c) => c.id === change.id));
    return withCategory(draft, change.id, (items) => {
      const known = reference.filter((id) => items.some((i) => i.id === id));
      let sequence = known;
      const current = items.map((i) => i.id);
      for (const id of current) if (!known.includes(id)) sequence = insertNear(sequence, id, current);
      return arrange(items, sequence);
    });
  }
  const was = places(base).get(change.id);
  const now = places(draft).get(change.id);
  if (was && now && was.category.id === now.category.id) {
    return withCategory(draft, was.category.id, (items) =>
      items.map((i) => (i.id === change.id ? was.item : i)),
    );
  }
  const without: Menu = {
    ...draft,
    categories: draft.categories.map((c) => ({ ...c, items: c.items.filter((i) => i.id !== change.id) })),
  };
  if (!was) return without;
  return withCategory(without, was.category.id, (items) => {
    const reference = idsOf(was.category);
    const sequence = insertNear(
      items.map((i) => i.id),
      change.id,
      reference,
    );
    return arrange([...items, was.item], sequence);
  });
}

function withCategory(menu: Menu, id: string, change: (items: Item[]) => Item[]): Menu {
  return {
    ...menu,
    categories: menu.categories.map((c) => (c.id === id ? { ...c, items: change(c.items) } : c)),
  };
}

const arrange = (items: Item[], sequence: string[]): Item[] =>
  sequence.flatMap((id) => items.find((i) => i.id === id) ?? []);

export type Choice = "mine" | "theirs";
export type Conflict = {
  id: string;
  name: string;
  /** `image`: the two sides are paths of images. */
  fields: { label: string; mine: string; theirs: string; image?: boolean }[];
};

/**
 * The website's file changed on GitHub since the draft was started: `base` is the version the draft starts from,
 * `mine` the draft, `theirs` the version now on GitHub. Each piece of information of a dish is taken from the
 * side that changed it. When both sides changed the same one differently, the restaurateur chooses (`choices`,
 * by dish). Categories, languages and everything else always come from GitHub.
 */
export function mergeMenus(
  base: Menu,
  mine: Menu,
  theirs: Menu,
  choices: Record<string, Choice> = {},
): { menu: Menu; conflicts: Conflict[] } {
  const [inBase, inMine, inTheirs] = [places(base), places(mine), places(theirs)];
  const conflicts: Conflict[] = [];
  const kept = new Map<string, { item: Item; category: string }>();
  const keep = (place: Place) => kept.set(place.item.id, { item: place.item, category: place.category.id });

  for (const id of new Set([...inTheirs.keys(), ...inMine.keys()])) {
    const [b, m, t] = [inBase.get(id), inMine.get(id), inTheirs.get(id)];
    if (!b) {
      // New on one side. New on both: published from here already, the draft is the most recent.
      const added = m ?? t;
      if (added) keep(added);
      continue;
    }
    if (m && t) {
      const { item, fields } = mergeItem(b.item, m.item, t.item, theirs.tags, choices[id]);
      if (fields.length && !choices[id]) conflicts.push({ id, name: t.item.name.fr, fields });
      const moved = m.category.id !== b.category.id;
      kept.set(id, { item, category: moved ? m.category.id : t.category.id });
      continue;
    }
    // Deleted on one side: fine, unless the other side changed it.
    const left = m ?? t;
    if (!left || view(left.item) === view(b.item)) continue;
    if (!choices[id]) {
      const [gone, changed] = ["supprimé", "modifié"];
      const field = { label: "Plat", mine: m ? changed : gone, theirs: t ? changed : gone };
      conflicts.push({ id, name: b.item.name.fr, fields: [field] });
    }
    if ((choices[id] ?? "theirs") === (m ? "mine" : "theirs")) keep(left);
  }

  const last = theirs.categories.at(-1)?.id;
  const known = new Set(theirs.categories.map((c) => c.id));
  const items = [...kept.values()].map((k) => k.item);
  const categories = theirs.categories.map((category) => {
    const wanted = new Set<string>();
    // A category deleted on GitHub: its changed dishes go to the last one.
    for (const [id, k] of kept)
      if ((known.has(k.category) ? k.category : last) === category.id) wanted.add(id);
    const [orderB, orderM, orderT] = [base, mine, theirs].map((menu) =>
      idsOf(menu.categories.find((c) => c.id === category.id)),
    ) as [string[], string[], string[]];
    const [lead, other] = sameOrder(orderB, orderM) ? [orderT, orderM] : [orderM, orderT];
    let sequence = lead.filter((id) => wanted.has(id));
    for (const id of other) {
      if (wanted.has(id) && !sequence.includes(id)) sequence = insertNear(sequence, id, other);
    }
    for (const id of wanted) if (!sequence.includes(id)) sequence = [...sequence, id];
    return { ...category, items: arrange(items, sequence) };
  });
  return { menu: { ...theirs, categories }, conflicts };
}

type Tags = Menu["tags"];
/** What the restaurateur can change, one entry per piece of information, in French. */
const FIELDS: Record<FieldName, { label: string; show: (i: Item, tags?: Tags) => string }> = {
  name: { label: "Nom", show: (i) => i.name.fr },
  description: { label: "Description", show: (i) => i.description?.fr ?? "" },
  prices: { label: "Prix", show: (i) => pricesText(i.prices) },
  addons: {
    label: "Suppléments",
    show: (i) => (i.addons ?? []).map((a) => `${a.name.fr} ${formatAmount(a.amount)}`).join(", "),
  },
  photo: { label: "Photo", show: (i) => i.photo?.large ?? "" },
  tags: { label: "Mentions", show: (i, tags) => (i.tags ?? []).map((tag) => tags?.[tag] ?? tag).join(", ") },
  hidden: { label: "Visibilité", show: (i) => (i.hidden ? "masqué" : "visible") },
};
type FieldName = "name" | "description" | "prices" | "addons" | "photo" | "tags" | "hidden";
const FIELD_NAMES = Object.keys(FIELDS) as FieldName[];

const view = (item: Item) => FIELD_NAMES.map((f) => FIELDS[f].show(item)).join("\n");

function mergeItem(b: Item, m: Item, t: Item, tags: Tags, choice?: Choice) {
  let item: Item = t;
  const fields: Conflict["fields"] = [];
  for (const name of FIELD_NAMES) {
    const { label, show } = FIELDS[name];
    const [was, mine, theirs] = [show(b, tags), show(m, tags), show(t, tags)];
    if (mine === was || mine === theirs) continue;
    const both = theirs !== was;
    if (both) fields.push({ label, mine, theirs, ...(name === "photo" && { image: true }) });
    if (!both || choice === "mine") item = { ...item, ...mineOver(name, m, t) };
  }
  return { item, fields };
}

/** One field of the draft, with the translations found on GitHub. */
function mineOver(field: FieldName, m: Item, t: Item): Partial<Item> {
  switch (field) {
    case "name":
      return { name: withFrench(t.name, m.name.fr) };
    case "description":
      return { description: m.description && withFrench(t.description, m.description.fr) };
    case "prices": {
      const label = (text: Text) => t.prices.find((p) => p.label?.fr === text.fr)?.label ?? text;
      return { prices: m.prices.map((p) => (p.label ? { ...p, label: label(p.label) } : p)) };
    }
    case "addons": {
      const name = (text: Text) => t.addons?.find((a) => a.name.fr === text.fr)?.name ?? text;
      return { addons: m.addons?.map((a) => ({ ...a, name: name(a.name) })) };
    }
    default:
      return { [field]: m[field] };
  }
}

/**
 * The text with a new French version. Its translations no longer match: they are kept aside (`stale`), and the
 * website shows the French until the platform admin confirms or replaces them.
 */
export function withFrench(text: Text | undefined, fr: string): Text {
  if (!text) return { fr };
  if (text.fr === fr) return text;
  const { stale: _, ...rest } = text;
  const stale = Object.keys(rest).filter((lang) => lang !== "fr");
  return { ...rest, fr, ...(stale.length && { stale }) };
}

/**
 * The dishes of an older version, in the categories of today: going back never undoes what the platform admin did
 * to the categories, nor to the dishes shown on the home page.
 */
export function restoreDishes(current: Menu, old: Menu): Menu {
  const [then, now] = [places(old), places(current)];
  const known = new Set(current.categories.map((c) => c.id));
  const former = new Set(old.categories.map((c) => c.id));
  return {
    ...current,
    categories: current.categories.map((category) => {
      const items = [...then.values()].flatMap(({ item, category: was }) => {
        const today = now.get(item.id);
        // Its category no longer exists: it stays where it is today.
        if ((known.has(was.id) ? was.id : today?.category.id) !== category.id) return [];
        if (!today) return { ...item, featured: undefined };
        const { featured, site } = today.item;
        return { ...item, featured, site, hidden: featured ? undefined : item.hidden };
      });
      const kept = category.items.filter((i) => !then.has(i.id) && (i.featured || !former.has(category.id)));
      return { ...category, items: [...items, ...kept] };
    }),
  };
}
