/** "Camille Martin" → first name "Camille", last name "Martin". A single word gives no last name. */
export function splitName(full: string): { firstName: string; lastName: string } {
  const [first = "", ...rest] = full.trim().split(/\s+/);
  return { firstName: first, lastName: rest.join(" ") };
}

/** First and last name as one string, without a stray space when there is no last name. */
export function fullName(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`.trim();
}
