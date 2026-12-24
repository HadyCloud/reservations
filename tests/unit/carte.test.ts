import { readFileSync } from "node:fs";
import { LIMITS, type Menu, parseMenu, serializeMenu } from "@/modules/websites/menu";
import { photoPaths } from "@/modules/websites/photos";
import { carteSchema, menuText } from "../../docs/carte-schema";

/**
 * The example of docs/carte.md, and the model of a reader next to it, follow the format of the platform.
 * `CARTE=../new-website/content/carte.json pnpm test carte` checks the menu of a website instead of the example.
 */
const { CARTE } = process.env;
const example = /```json\n([\s\S]+?)```/.exec(readFileSync("docs/carte.md", "utf8"))?.[1] ?? "";

it(`${CARTE ?? "the example of docs/carte.md"} is a menu the platform can edit`, () => {
  const read = parseMenu(CARTE ? readFileSync(CARTE, "utf8") : example);
  expect(read.ok ? null : read.error).toBeNull();
});

describe("the reader of a new website", () => {
  const menu = (change?: (menu: Menu) => void): Menu => {
    const copy = JSON.parse(example) as Menu;
    change?.(copy);
    return copy;
  };
  const dish = (menu: Menu, id: string) => {
    const found = menu.categories.flatMap((c) => c.items).find((i) => i.id === id);
    if (!found) throw new Error("no such dish");
    return found;
  };
  const shown = (menu: Menu) => carteSchema.parse(menu).categories;
  const problem = (menu: Menu) => carteSchema.safeParse(menu).error?.issues[0]?.message;

  it("shows neither sold-out dishes nor empty categories", () => {
    expect(shown(menu()).map((c) => c.items.map((i) => i.id))).toEqual([
      ["houmous"],
      ["chich-taouk"],
      ["ayran"],
    ]);
    const without = menu((m) => Object.assign(dish(m, "ayran"), { hidden: true }));
    expect(shown(without).map((c) => c.id)).toEqual(["mezzes", "grillades"]);
  });

  it("shows the French while a translation is missing or out of date", () => {
    const { name, description } = shown(menu())[0]?.items[0] ?? {};
    expect(name && menuText(name, "en")).toBe("Hummus");
    expect(name && menuText(name, "ar")).toBe("Houmous");
    expect(description && menuText(description, "en")).toBe("Pois chiches, tahini, citron");
  });

  it("gives the address of the photos", () => {
    expect(shown(menu())[0]?.items[0]?.photo?.small).toBe("/images/houmous-480.jpg");
  });

  it("reads the largest dish the platform can write", () => {
    const text = (max: number) => ({ fr: "é".repeat(max), en: "e".repeat(max), stale: ["en"] });
    const largest = menu((m) =>
      Object.assign(dish(m, "ayran"), {
        name: text(LIMITS.name),
        description: text(LIMITS.description),
        prices: Array.from({ length: 10 }, () => ({ label: text(LIMITS.label), amount: LIMITS.amount })),
        addons: Array.from({ length: LIMITS.addons }, () => ({ name: text(LIMITS.name), amount: 1 })),
        tags: Object.keys(m.tags ?? {}),
        photo: photoPaths("ayran", "ab12cd34"),
      }),
    );
    const read = parseMenu(JSON.stringify(largest));
    if (!read.ok) throw new Error(read.error);
    const written = JSON.parse(serializeMenu(read.menu));
    expect(shown(written).at(-1)?.items[0]).toMatchObject({
      name: { fr: "é".repeat(LIMITS.name) },
      photo: { large: "/carte-photos/ayran-ab12cd34-1280.jpg" },
    });
  });

  it("refuses what the pages could not show", () => {
    expect(problem(menu())).toBeUndefined();
    expect(problem(menu((m) => Object.assign(dish(m, "ayran"), { id: "houmous" })))).toContain('"houmous"');
    expect(problem(menu((m) => Object.assign(dish(m, "houmous"), { photo: undefined })))).toContain("photo");
    expect(problem(menu((m) => Object.assign(dish(m, "houmous"), { hidden: true })))).toContain("hidden");
    expect(
      problem(menu((m) => Object.assign(dish(m, "ayran"), { prices: [{ amount: 3.5 }] }))),
    ).toBeDefined();
    expect(problem(menu((m) => Object.assign(m, { tags: { halal: "Halal" } })))).toContain('"halal"');
  });
});
