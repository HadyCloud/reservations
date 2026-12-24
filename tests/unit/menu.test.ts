import { isImagePath, type Menu, parseMenu, pricesText, serializeMenu } from "@/modules/websites/menu";
import { photoOfPath, photoPaths, photoProblem } from "@/modules/websites/photos";
import { formatAmount, parseAmount } from "@/modules/websites/price";
import { applyTranslations, translationTasks } from "@/modules/websites/translations";
import { jpeg, MENU } from "../menu-fixture";

/** The fixture after a change made on a copy. */
const changed = (change: (menu: Menu) => void): Menu => {
  const menu = structuredClone(MENU);
  change(menu);
  return menu;
};
const dish = (menu: Menu, category: number, item: number) => {
  const found = menu.categories[category]?.items[item];
  if (!found) throw new Error("no such dish");
  return found;
};
const problem = (menu: unknown) => {
  const result = parseMenu(JSON.stringify(menu));
  return result.ok ? null : result.error;
};

describe("carte.json", () => {
  it("reads back exactly what it writes", () => {
    const json = serializeMenu(MENU);
    const read = parseMenu(json);
    expect(read).toEqual({ ok: true, menu: MENU });
    expect(json.endsWith("}\n")).toBe(true);
  });

  it("writes the same file whatever the order of the keys, and drops what is empty", () => {
    const messy = changed((menu) => {
      const item = dish(menu, 1, 0);
      menu.categories[1]?.items.splice(0, 1, {
        site: undefined,
        hidden: false,
        tags: [],
        addons: [],
        prices: item.prices,
        name: { en: "Queen", fr: "Reine", stale: [] },
        description: item.description,
        id: item.id,
      });
      dish(menu, 0, 0).tags = ["vege"];
    });
    expect(serializeMenu(messy)).toBe(serializeMenu(MENU));
  });

  it("refuses a menu the website could not show, and says where the problem is", () => {
    expect(parseMenu("{")).toMatchObject({ ok: false, error: expect.stringContaining("JSON illisible") });
    expect(problem({ ...MENU, languages: ["en", "fr"] })).toContain("must start with fr");
    expect(problem(changed((m) => Object.assign(dish(m, 0, 1), { price: 3 })))).toContain(
      "categories.0.items.1",
    );
    expect(problem(changed((m) => Object.assign(dish(m, 0, 1), { id: "cola" })))).toContain('id "cola"');
    expect(problem(changed((m) => Object.assign(dish(m, 0, 1), { tags: ["halal"] })))).toContain('"halal"');
    expect(problem(changed((m) => Object.assign(dish(m, 0, 1).name, { es: "Falafel" })))).toContain('"es"');
    expect(problem(changed((m) => Object.assign(dish(m, 0, 1).name, { stale: ["ar"] })))).toContain('"ar"');
    expect(problem(changed((m) => Object.assign(dish(m, 0, 1), { prices: [{ amount: 9.5 }] })))).toContain(
      "prices.0.amount",
    );
  });

  it("accepts only images inside the repository", () => {
    for (const path of ["public/images/a-1.jpg", "public/a b.jpg", "src/assets/img/1.webp"]) {
      expect(isImagePath(path)).toBe(!path.includes(" "));
    }
    for (const path of ["/etc/a.jpg", "../a.jpg", "public/../a.jpg", "public//a.jpg", "a.svg", ".env"]) {
      expect(isImagePath(path)).toBe(false);
    }
  });
});

describe("prices", () => {
  it("reads what people type", () => {
    const typed = { "8,50": 850, "8.5": 850, " 12 € ": 1200, "8€50": 850, "1 200": 120_000, "0,90": 90 };
    for (const [input, cents] of Object.entries(typed)) expect(parseAmount(input)).toBe(cents);
    for (const input of ["", "gratuit", "-3", "8,505", "8,5,0", "12345"])
      expect(parseAmount(input)).toBeNull();
  });

  it("shows them the French way", () => {
    expect([formatAmount(850), formatAmount(1200), formatAmount(5)]).toEqual([
      "8,50\u00a0€",
      "12\u00a0€",
      "0,05\u00a0€",
    ]);
    expect(pricesText(dish(MENU, 1, 0).prices)).toBe("L · 30 cm\u00a0: 12\u00a0€");
  });
});

describe("photos", () => {
  it("accepts a JPEG of the right size without the camera's metadata", () => {
    expect(photoProblem(jpeg(1280, 960), "large")).toBeNull();
    expect(photoProblem(jpeg(360, 480), "small")).toBeNull();
    // Safari always adds a few bytes of its own.
    expect(photoProblem(jpeg(1280, 960, 70), "large")).toBeNull();
  });

  it("refuses anything else", () => {
    expect(photoProblem(jpeg(1280, 960, 5000), "large")).toContain("metadata");
    expect(photoProblem(jpeg(1280, 960), "small")).toContain("larger");
    expect(photoProblem(jpeg(1280, 960).slice(0, 40), "large")).toContain("not a complete JPEG");
    expect(photoProblem(Buffer.from("<svg onload='x'/>").toString("base64"), "large")).toContain("not");
    expect(photoProblem("data:image/jpeg;base64,", "large")).toContain("base64");
    expect(photoProblem("A".repeat(900_000), "large")).toContain("too large");
  });

  it("finds a photo from its path", () => {
    const paths = photoPaths("houmous-k3f9", "abcd1234");
    expect(paths.small).toBe("public/carte-photos/houmous-k3f9-abcd1234-480.jpg");
    expect(photoOfPath(paths.large)).toEqual({ id: "abcd1234", size: "large" });
    expect(photoOfPath("public/images/houmous-480.jpg")).toBeNull();
  });
});

describe("translations", () => {
  const menu = changed((m) => {
    // New text, changed text, and the same label twice.
    dish(m, 0, 1).name = { fr: "Falafel maison", en: "Falafel", stale: ["en"] };
    dish(m, 1, 0).prices.push({ label: { fr: "XL · 36 cm" }, amount: 1500 });
    m.categories[2]?.items.push({
      id: "menu",
      name: { fr: "Menu midi" },
      prices: [{ label: { fr: "Part" }, amount: 900 }],
    });
    m.categories[1]?.items.push({
      id: "margherita",
      name: { fr: "Margherita", en: "Margherita" },
      prices: [{ label: { fr: "Part" }, amount: 300 }],
    });
  });

  it("lists every text once, with the former translation or the one already used elsewhere", () => {
    expect(translationTasks(MENU)).toEqual([]);
    expect(translationTasks(menu)).toEqual([
      {
        kind: "name",
        fr: "Falafel maison",
        where: ["Falafel maison"],
        languages: [{ lang: "en", suggestion: { value: "Falafel", from: "former" } }],
      },
      {
        kind: "label",
        fr: "XL · 36 cm",
        where: ["Reine"],
        languages: [{ lang: "en", suggestion: { value: "XL · 14 in", from: "known" } }],
      },
      { kind: "label", fr: "Part", where: ["Margherita", "Menu midi"], languages: [{ lang: "en" }] },
      { kind: "name", fr: "Menu midi", where: ["Menu midi"], languages: [{ lang: "en" }] },
    ]);
  });

  it("fills them in everywhere, and leaves alone a text that changed in between", () => {
    const { menu: result, applied } = applyTranslations(menu, [
      { kind: "name", fr: "Falafel maison", lang: "en", value: "Homemade falafel" },
      { kind: "label", fr: "Part", lang: "en", value: "Slice" },
      { kind: "name", fr: "Menu du midi", lang: "en", value: "Lunch menu" },
      // Already translated: not replaced from this page.
      { kind: "name", fr: "Houmous", lang: "en", value: "Houmous" },
    ]);
    expect(applied).toBe(2);
    const read = parseMenu(serializeMenu(result));
    if (!read.ok) throw new Error(read.error);
    expect(dish(read.menu, 0, 1).name).toEqual({ fr: "Falafel maison", en: "Homemade falafel" });
    expect(dish(read.menu, 0, 0).name.en).toBe("Hummus");
    expect(translationTasks(read.menu).map((t) => t.fr)).toEqual(["XL · 36 cm", "Menu midi"]);
  });
});
