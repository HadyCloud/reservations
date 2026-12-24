import type { Item, Text } from "./menu";

/** Amounts are integers, in cents. Nothing here but types is imported: also used in the browser. */

/** 800 → "8 €", 850 → "8,50 €". */
export function formatAmount(cents: number): string {
  return `${amountInput(cents)}\u00a0€`;
}

/** The same amount as typed in a form field: 850 → "8,50". */
export function amountInput(cents: number): string {
  const rest = cents % 100;
  return `${Math.trunc(cents / 100)}${rest ? `,${String(rest).padStart(2, "0")}` : ""}`;
}

/** "8,50", "8.5 €" or "8€50" → 850. Null when it is not a price. */
export function parseAmount(input: string): number | null {
  const m = /^(\d{1,4})(?:[.,€](\d{1,2}))?€?$/.exec(input.replace(/\s/g, ""));
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

export type PriceLine = { label?: Text; amount?: number };

/** The price lines of a dish's form: its own, then the ones its category usually has. */
export function priceLines(
  category: { priceLabels?: Text[] },
  item: Pick<Item, "prices"> | null,
): PriceLine[] {
  const lines: PriceLine[] = [...(item?.prices ?? [])];
  for (const label of category.priceLabels ?? []) {
    if (!lines.some((line) => line.label?.fr === label.fr)) lines.push({ label });
  }
  return lines.length ? lines : [{}];
}
