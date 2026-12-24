import {
  type Change,
  changeSentence,
  listChanges,
  mergeMenus,
  restoreDishes,
  revertChange,
} from "@/modules/websites/changes";
import { type DishInput, removeDish, reorder, saveDish, setHidden } from "@/modules/websites/edit";
import { findCategory, findItem, type Menu, serializeMenu } from "@/modules/websites/menu";
import { priceLines } from "@/modules/websites/price";
import { MENU } from "../menu-fixture";

/** What the form of an existing dish sends when nothing is changed. */
function form(menu: Menu, id: string, change: Partial<DishInput> = {}): DishInput {
  const place = findItem(menu, id);
  if (!place) throw new Error("no such dish");
  const { item, category } = place;
  return {
    name: item.name.fr,
    description: item.description?.fr ?? "",
    category: category.id,
    prices: item.prices.map((p) => ({ label: p.label?.fr ?? "", value: String(p.amount / 100) })),
    addons: (item.addons ?? []).map((a, from) => ({ from, name: a.name.fr, price: String(a.amount / 100) })),
    tags: item.tags ?? [],
    photo: null,
    ...change,
  };
}

const NEW: DishInput = {
  name: "Kebbé",
  description: "Boulgour, bœuf, pignons",
  category: "mezze",
  prices: [{ label: "", value: "9,50" }],
  addons: [],
  tags: [],
  photo: "abcd1234",
};

function save(menu: Menu, id: string | null, input: DishInput): { menu: Menu; id: string } {
  const result = saveDish(MENU, menu, id, input);
  if (!result.ok) throw new Error(result.message);
  return result;
}
const edit = (menu: Menu, id: string, change: Partial<DishInput>) =>
  save(menu, id, form(menu, id, change)).menu;
const refusal = (id: string | null, input: DishInput) => {
  const result = saveDish(MENU, MENU, id, input);
  return result.ok ? null : result.message;
};
const same = (a: Menu, b: Menu) => expect(serializeMenu(a)).toBe(serializeMenu(b));
const ids = (menu: Menu, category: string) => findCategory(menu, category)?.items.map((i) => i.id);
const sentences = (menu: Menu) => listChanges(MENU, menu).map(changeSentence);

describe("editing a dish", () => {
  it("changes nothing when the form is sent as it was", () => {
    for (const { items } of MENU.categories) {
      for (const { id } of items) same(edit(MENU, id, {}), MENU);
    }
  });

  it("keeps the former translation aside when the French changes, and takes it back when it returns", () => {
    const renamed = edit(MENU, "falafel", { name: "  Falafel   maison " });
    expect(findItem(renamed, "falafel")?.item.name).toEqual({
      fr: "Falafel maison",
      en: "Falafel",
      stale: ["en"],
    });
    same(edit(renamed, "falafel", { name: "Falafel" }), MENU);
    // A price has no translation to lose.
    const priced = edit(MENU, "falafel", { prices: [{ label: "", value: "9,90" }] });
    expect(findItem(priced, "falafel")?.item).toMatchObject({
      name: { fr: "Falafel", en: "Falafel" },
      prices: [{ amount: 990 }],
    });
    expect(sentences(priced)).toEqual(["Falafel : prix 9\u00a0€ → 9,90\u00a0€"]);
  });

  it("offers the usual sizes of the category, and drops the ones left empty", () => {
    const pizzas = findCategory(MENU, "pizzas");
    if (!pizzas) throw new Error("no pizzas");
    const lines = priceLines(pizzas, findItem(MENU, "reine")?.item ?? null);
    expect(lines.map((l) => [l.label?.fr, l.amount])).toEqual([
      ["L · 30 cm", 1200],
      ["XL · 36 cm", undefined],
    ]);
    const next = edit(MENU, "reine", {
      prices: [
        { label: "L · 30 cm", value: "" },
        { label: "XL · 36 cm", value: "16" },
      ],
    });
    expect(findItem(next, "reine")?.item.prices).toEqual([
      { label: { fr: "XL · 36 cm", en: "XL · 14 in" }, amount: 1600 },
    ]);
    expect(refusal("reine", form(MENU, "reine", { prices: [{ label: "XXL", value: "20" }] }))).toContain(
      "rechargez",
    );
  });

  it("keeps the translation of an extra that is only moved or repriced", () => {
    const next = edit(MENU, "houmous", {
      addons: [
        { from: null, name: "Viande", price: "3" },
        { from: 0, name: "Pain", price: "2" },
        { from: null, name: "", price: "" },
      ],
    });
    expect(findItem(next, "houmous")?.item.addons).toEqual([
      { name: { fr: "Viande" }, amount: 300 },
      { name: { fr: "Pain", en: "Bread" }, amount: 200 },
    ]);
  });

  it("asks for everything on a new dish", () => {
    expect(refusal(null, { ...NEW, photo: null })).toContain("photo");
    expect(refusal(null, { ...NEW, name: " " })).toContain("nom");
    expect(refusal(null, { ...NEW, description: "" })).toContain("description");
    expect(refusal(null, { ...NEW, prices: [{ label: "", value: "" }] })).toContain("prix");
    expect(refusal(null, { ...NEW, prices: [{ label: "", value: "0" }] })).toContain("Prix invalide");
    expect(refusal(null, { ...NEW, addons: [{ from: null, name: "Pain", price: "" }] })).toContain(
      "« Pain »",
    );
    expect(refusal(null, { ...NEW, category: "desserts" })).toContain("catégorie");

    const { menu, id } = save(MENU, null, { ...NEW, addons: [{ from: null, name: "Pain", price: "1,5" }] });
    expect(id).toMatch(/^kebbe-[a-z0-9]{4}$/);
    expect(ids(menu, "mezze")).toEqual(["houmous", "falafel", "taboule", id]);
    expect(findItem(menu, id)?.item.photo?.small).toBe(`public/carte-photos/${id}-abcd1234-480.jpg`);
    // In a plain list, the website shows neither photo nor description.
    save(MENU, null, { ...NEW, category: "boissons", description: "", photo: null });
  });

  it("does not let an existing dish lose its price or its description", () => {
    expect(refusal("falafel", form(MENU, "falafel", { description: "" }))).toContain("description");
    expect(refusal("falafel", form(MENU, "falafel", { prices: [{ label: "", value: "" }] }))).toContain(
      "prix",
    );
    const free = structuredClone(MENU);
    const falafel = findItem(free, "falafel")?.item;
    if (falafel) falafel.prices = [];
    // Its price was never published: it can stay so.
    expect(saveDish(free, free, "falafel", form(free, "falafel", { name: "Falafels" })).ok).toBe(true);
  });
});

describe("list of changes", () => {
  it("says in French what will go online", () => {
    let menu = edit(MENU, "falafel", { prices: [{ label: "", value: "15" }], tags: ["vege"] });
    menu = setHidden(menu, "taboule", true);
    menu = removeDish(menu, "cola");
    menu = edit(menu, "reine", { category: "mezze", photo: "abcd1234", description: "Jambon" });
    const added = save(menu, null, {
      ...NEW,
      category: "pizzas",
      prices: [{ label: "L · 30 cm", value: "9,5" }],
    });
    const reordered = reorder(added.menu, "mezze", ["taboule", "houmous", "falafel", "reine"]);
    if (!reordered) throw new Error("not reordered");
    expect(sentences(reordered)).toEqual([
      "Taboulé : masqué",
      "Falafel : prix 9\u00a0€ → 15\u00a0€, mention « Végétarien » ajoutée",
      "Reine : description modifiée, photo ajoutée, déplacé dans Mezzés",
      "Ordre changé dans Mezzés",
      "Nouveau plat : Kebbé, L · 30 cm\u00a0: 9,50\u00a0€",
      "Plat supprimé : Cola",
    ]);
    expect(listChanges(MENU, reordered).flatMap((c) => c.jumps)).toEqual(["9\u00a0€ → 15\u00a0€"]);

    // Every change can be cancelled on its own; all of them bring the published menu back.
    const cancelled = listChanges(MENU, reordered).reduce<Menu>(
      (m, c: Change) => revertChange(MENU, m, c),
      reordered,
    );
    same(cancelled, MENU);
  });

  it("does not take a new or a deleted dish for a change of order", () => {
    const { menu } = save(removeDish(MENU, "houmous"), null, NEW);
    expect(listChanges(MENU, menu).map((c) => c.kind)).toEqual(["added", "removed"]);
    expect(ids(revertChange(MENU, menu, { kind: "removed", id: "houmous" }), "mezze")?.[0]).toBe("houmous");
    expect(reorder(MENU, "mezze", ["houmous", "falafel"])).toBeNull();
    expect(reorder(MENU, "mezze", ["houmous", "houmous", "falafel"])).toBeNull();
  });
});

describe("the file changed on GitHub in the meantime", () => {
  it("keeps the changes of both sides", () => {
    const { menu: mine, id } = save(
      edit(MENU, "falafel", { prices: [{ label: "", value: "9,5" }] }),
      null,
      NEW,
    );
    let theirs = edit(MENU, "falafel", { description: "Fèves, herbes, sésame" });
    theirs = removeDish(edit(theirs, "taboule", { name: "Taboulé libanais" }), "cola");
    theirs.categories[1] = {
      ...(theirs.categories[1] as Menu["categories"][number]),
      name: { fr: "Nos pizzas" },
    };

    const { menu, conflicts } = mergeMenus(MENU, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(ids(menu, "mezze")).toEqual(["houmous", "falafel", "taboule", id]);
    expect(ids(menu, "boissons")).toEqual([]);
    expect(findCategory(menu, "pizzas")?.name.fr).toBe("Nos pizzas");
    const falafel = findItem(menu, "falafel")?.item;
    expect([falafel?.prices, falafel?.description?.fr]).toEqual([[{ amount: 950 }], "Fèves, herbes, sésame"]);
    expect(listChanges(theirs, menu).map((c) => c.kind)).toEqual(["edited", "added"]);
  });

  it("asks when the same information changed on both sides, and follows the answer", () => {
    const mine = edit(removeDish(MENU, "taboule"), "falafel", { prices: [{ label: "", value: "10" }] });
    let theirs = edit(MENU, "falafel", { prices: [{ label: "", value: "11" }], name: "Falafels" });
    theirs = edit(theirs, "taboule", { prices: [{ label: "", value: "8,5" }] });
    const { conflicts } = mergeMenus(MENU, mine, theirs);
    expect(conflicts).toEqual([
      {
        id: "falafel",
        name: "Falafels",
        fields: [{ label: "Prix", mine: "10\u00a0€", theirs: "11\u00a0€" }],
      },
      { id: "taboule", name: "Taboulé", fields: [{ label: "Plat", mine: "supprimé", theirs: "modifié" }] },
    ]);
    const kept = mergeMenus(MENU, mine, theirs, { falafel: "mine", taboule: "mine" });
    expect(kept.conflicts).toEqual([]);
    expect(findItem(kept.menu, "falafel")?.item).toMatchObject({
      name: { fr: "Falafels" },
      prices: [{ amount: 1000 }],
    });
    expect(findItem(kept.menu, "taboule")).toBeNull();
    same(mergeMenus(MENU, mine, theirs, { falafel: "theirs", taboule: "theirs" }).menu, theirs);
  });

  it("shows the marks by their name and the photos as images", () => {
    const mine = edit(MENU, "houmous", { tags: ["sans-gluten"], photo: "aaaa1111" });
    const theirs = edit(MENU, "houmous", { tags: ["vege", "sans-gluten"], photo: "bbbb2222" });
    expect(mergeMenus(MENU, mine, theirs).conflicts[0]?.fields).toEqual([
      {
        label: "Photo",
        mine: "public/carte-photos/houmous-aaaa1111-1280.jpg",
        theirs: "public/carte-photos/houmous-bbbb2222-1280.jpg",
        image: true,
      },
      { label: "Mentions", mine: "Sans gluten", theirs: "Végétarien, Sans gluten" },
    ]);
  });

  it("does not find a conflict with its own publication", () => {
    const { menu: mine } = save(edit(MENU, "falafel", { name: "Falafels" }), null, NEW);
    const { menu, conflicts } = mergeMenus(MENU, mine, mine);
    expect(conflicts).toEqual([]);
    same(menu, mine);
  });

  it("keeps the new translations, except those of a text changed here", () => {
    const mine = edit(MENU, "falafel", { name: "Falafels" });
    const theirs = structuredClone(MENU);
    for (const id of ["falafel", "taboule"]) {
      const item = findItem(theirs, id)?.item;
      if (item) item.name.en = `New ${id}`;
    }
    const { menu } = mergeMenus(MENU, mine, theirs);
    expect(findItem(menu, "falafel")?.item.name).toEqual({
      fr: "Falafels",
      en: "New falafel",
      stale: ["en"],
    });
    expect(findItem(menu, "taboule")?.item.name.en).toBe("New taboule");
  });

  it("follows the new order, or keeps the one chosen here, and moves dishes out of a deleted category", () => {
    const order = reorder(MENU, "mezze", ["taboule", "houmous", "falafel"]);
    const added = save(MENU, null, NEW);
    if (!order) throw new Error("not reordered");
    expect(ids(mergeMenus(MENU, order, added.menu).menu, "mezze")).toEqual([
      "taboule",
      added.id,
      "houmous",
      "falafel",
    ]);
    expect(ids(mergeMenus(MENU, added.menu, order).menu, "mezze")).toEqual([
      "taboule",
      added.id,
      "houmous",
      "falafel",
    ]);
    const theirs = { ...MENU, categories: MENU.categories.filter((c) => c.id !== "pizzas") };
    const mine = edit(MENU, "reine", { name: "Regina" });
    const { conflicts } = mergeMenus(MENU, mine, theirs);
    expect(conflicts.map((c) => c.id)).toEqual(["reine"]);
    expect(ids(mergeMenus(MENU, mine, theirs, { reine: "mine" }).menu, "boissons")).toEqual([
      "cola",
      "reine",
    ]);
  });
});

describe("going back to an older version", () => {
  it("brings the dishes back, not the categories nor the choices of the platform admin", () => {
    const now = structuredClone(MENU);
    const mezze = findCategory(now, "mezze");
    if (!mezze) throw new Error("no mezze");
    mezze.name = { fr: "Entrées" };
    const falafel = findItem(now, "falafel")?.item;
    if (falafel) Object.assign(falafel, { featured: true, prices: [{ amount: 1000 }] });
    now.categories.push({
      id: "desserts",
      name: { fr: "Desserts" },
      items: [{ id: "baklava", name: { fr: "Baklava" }, prices: [{ amount: 500 }] }],
    });
    now.categories.splice(1, 1);

    const old = setHidden(MENU, "falafel", true);
    const back = restoreDishes(now, old);
    expect(back.categories.map((c) => c.name.fr)).toEqual(["Entrées", "Boissons", "Desserts"]);
    expect(ids(back, "desserts")).toEqual(["baklava"]);
    // On the home page today: it stays visible.
    expect(findItem(back, "falafel")?.item).toMatchObject({ prices: [{ amount: 900 }], featured: true });
    expect(findItem(back, "falafel")?.item.hidden).toBeUndefined();
  });
});
