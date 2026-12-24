import type { Menu } from "@/modules/websites/menu";

/** A small menu with one of everything: two languages, sizes, extras, tags, a plain list. */
export const MENU: Menu = {
  version: 1,
  languages: ["fr", "en"],
  tags: { vege: "Végétarien", "sans-gluten": "Sans gluten" },
  categories: [
    {
      id: "mezze",
      name: { fr: "Mezzés", en: "Mezze" },
      site: { icon: "leaf" },
      items: [
        {
          id: "houmous",
          name: { fr: "Houmous", en: "Hummus" },
          description: { fr: "Pois chiches, tahini", en: "Chickpeas, tahini" },
          prices: [{ amount: 850 }],
          addons: [{ name: { fr: "Pain", en: "Bread" }, amount: 150 }],
          tags: ["vege"],
          photo: { small: "public/images/houmous-480.jpg", large: "public/images/houmous.jpg" },
          featured: true,
          site: { pieces: 4 },
        },
        {
          id: "falafel",
          name: { fr: "Falafel", en: "Falafel" },
          description: { fr: "Fèves et herbes", en: "Beans and herbs" },
          prices: [{ amount: 900 }],
        },
        {
          id: "taboule",
          name: { fr: "Taboulé", en: "Tabbouleh" },
          description: { fr: "Persil, tomate, citron", en: "Parsley, tomato, lemon" },
          prices: [{ amount: 800 }],
        },
      ],
    },
    {
      id: "pizzas",
      name: { fr: "Pizzas", en: "Pizzas" },
      priceLabels: [
        { fr: "L · 30 cm", en: "L · 12 in" },
        { fr: "XL · 36 cm", en: "XL · 14 in" },
      ],
      items: [
        {
          id: "reine",
          name: { fr: "Reine", en: "Queen" },
          description: { fr: "Jambon, champignons", en: "Ham, mushrooms" },
          prices: [{ label: { fr: "L · 30 cm", en: "L · 12 in" }, amount: 1200 }],
        },
      ],
    },
    {
      id: "boissons",
      name: { fr: "Boissons", en: "Drinks" },
      photos: false,
      items: [{ id: "cola", name: { fr: "Cola", en: "Cola" }, prices: [{ amount: 350 }] }],
    },
  ],
};

/** A complete JPEG file for `photoProblem`: its real size in the header, no actual image. */
export function jpeg(width: number, height: number, metadata = 0): string {
  const segment = (marker: number, data: number[]) => [
    0xff,
    marker,
    (data.length + 2) >> 8,
    (data.length + 2) & 0xff,
    ...data,
  ];
  const bytes = [0xff, 0xd8, ...segment(0xe0, [...Buffer.from("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0])];
  if (metadata) bytes.push(...segment(0xe1, [...Buffer.from("Exif\0\0"), ...new Array(metadata).fill(65)]));
  const size = [height >> 8, height & 0xff, width >> 8, width & 0xff];
  bytes.push(...segment(0xc0, [8, ...size, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]));
  bytes.push(...segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0]), 1, 2, 3, 0xff, 0xd9);
  return Buffer.from(bytes).toString("base64");
}
