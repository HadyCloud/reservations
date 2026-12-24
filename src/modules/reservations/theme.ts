/** Look of the embedded form, chosen in the integration code (query string of the iframe). */
export type Theme = { accent: string; bg: string; fg: string; radius: number; font: string | null };

export const DEFAULT_THEME: Theme = {
  accent: "#1f2937",
  bg: "#ffffff",
  fg: "#1f1a14",
  radius: 12,
  font: null,
};

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

function hex(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !HEX.test(value)) return fallback;
  const v = value.replace("#", "");
  const full = v.length === 3 ? [...v].map((c) => c + c).join("") : v;
  return `#${full.toLowerCase()}`;
}

export function parseTheme(sp: Record<string, string | string[] | undefined>): Theme {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]);
  const radius = Number(one("radius"));
  const font = one("font");
  return {
    accent: hex(one("accent"), DEFAULT_THEME.accent),
    bg: hex(one("bg"), DEFAULT_THEME.bg),
    fg: hex(one("fg"), DEFAULT_THEME.fg),
    radius:
      Number.isFinite(radius) && radius >= 0 && radius <= 32 ? Math.round(radius) : DEFAULT_THEME.radius,
    font: typeof font === "string" && /^[A-Za-z0-9 ]{2,40}$/.test(font) ? font : null,
  };
}

/** Black or white, whichever reads best on the given colour (WCAG relative luminance). */
export function readableOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.4 ? "#111111" : "#ffffff";
}

export function themeQuery(theme: Partial<Theme>, lang: string): string {
  const q = new URLSearchParams({ embed: "1", lang });
  if (theme.accent) q.set("accent", theme.accent.replace("#", ""));
  if (theme.bg) q.set("bg", theme.bg.replace("#", ""));
  if (theme.fg) q.set("fg", theme.fg.replace("#", ""));
  if (theme.radius !== undefined) q.set("radius", String(theme.radius));
  if (theme.font) q.set("font", theme.font);
  return q.toString();
}
