"use client";

import { useState } from "react";
import { buttonClass, inputClass, Label } from "./ui";

type Look = { accent: string; bg: string; fg: string; radius: number; font: string; lang: string };

/**
 * Builds the code a website pastes to show the booking section, with a live preview.
 * Two flavours: a plain HTML snippet (any site) and a React component (Next.js sites).
 */
export function EmbedBuilder({
  origin,
  slug,
  name,
  initial,
}: {
  origin: string;
  slug: string;
  name: string;
  initial?: Partial<Look>;
}) {
  const [look, setLook] = useState<Look>({
    accent: "#1f2937",
    bg: "#ffffff",
    fg: "#1f1a14",
    radius: 12,
    font: "",
    lang: "fr",
    ...initial,
  });
  const [copied, setCopied] = useState<string | null>(null);
  const set = <K extends keyof Look>(k: K, v: Look[K]) => setLook((l) => ({ ...l, [k]: v }));

  const attrs = [
    `data-resa="${slug}"`,
    `data-lang="${look.lang}"`,
    `data-accent="${look.accent}"`,
    `data-bg="${look.bg}"`,
    `data-fg="${look.fg}"`,
    `data-radius="${look.radius}"`,
    look.font ? `data-font="${look.font}"` : "",
  ].filter(Boolean);
  const html = `<!-- Réservations ${name} -->\n<section id="reserver">\n  <div ${attrs.join("\n       ")}></div>\n</section>\n<script src="${origin}/embed.js" async></script>`;

  const q = new URLSearchParams({
    embed: "1",
    lang: look.lang,
    accent: look.accent.slice(1),
    bg: look.bg.slice(1),
    fg: look.fg.slice(1),
    radius: String(look.radius),
  });
  if (look.font) q.set("font", look.font);
  const src = `${origin}/r/${slug}?${q.toString()}`;
  const react = `"use client";

import { useEffect, useRef } from "react";

/** Réservations ${name}: drop <Reservation /> where the section should appear. */
export function Reservation({ lang = "${look.lang}" }: { lang?: "fr" | "en" | "ar" }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== "${origin}" || e.source !== ref.current?.contentWindow) return;
      if (e.data?.type === "resa:height" && ref.current) ref.current.style.height = \`\${e.data.height}px\`;
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const params = "${q.toString().replace(/lang=[a-z]+&?/, "")}";
  return (
    <iframe
      ref={ref}
      title="Réservation"
      src={\`${origin}/r/${slug}?lang=\${lang}&\${params}\`}
      style={{ display: "block", width: "100%", minHeight: 520, border: 0, background: "transparent", colorScheme: "light" }}
    />
  );
}`;
  const direct = `${origin}/r/${slug}`;

  const copy = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    window.setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <div className="grid grid-cols-3 items-end gap-3">
          {(["accent", "bg", "fg"] as const).map((k) => (
            <div key={k}>
              <Label htmlFor={`look-${k}`}>
                {k === "accent" ? "Couleur boutons" : k === "bg" ? "Fond" : "Texte"}
              </Label>
              <input
                id={`look-${k}`}
                type="color"
                value={look[k]}
                onChange={(e) => set(k, e.target.value)}
                className="h-11 w-full cursor-pointer rounded-xl border border-line-strong bg-field p-1"
              />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <Label htmlFor="look-radius">Arrondis</Label>
            <select
              id="look-radius"
              className={inputClass}
              value={look.radius}
              onChange={(e) => set("radius", Number(e.target.value))}
            >
              <option value={0}>Carré</option>
              <option value={6}>Léger</option>
              <option value={12}>Moyen</option>
              <option value={24}>Rond</option>
            </select>
          </div>
          <div>
            <Label htmlFor="look-lang">Langue</Label>
            <select
              id="look-lang"
              className={inputClass}
              value={look.lang}
              onChange={(e) => set("lang", e.target.value)}
            >
              <option value="fr">Français</option>
              <option value="en">English</option>
              <option value="ar">العربية</option>
              <option value="auto">Celle du site</option>
            </select>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <Label htmlFor="look-font">Police Google</Label>
            <input
              id="look-font"
              className={inputClass}
              placeholder="Ex. Poppins"
              value={look.font}
              onChange={(e) => set("font", e.target.value.replace(/[^A-Za-z0-9 ]/g, ""))}
            />
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <Label className="mb-0">Code à coller dans le site (HTML)</Label>
            <button
              type="button"
              className={buttonClass("secondary", "min-h-9 px-3")}
              onClick={() => copy("html", html)}
            >
              {copied === "html" ? "Copié ✓" : "Copier"}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl bg-[#1a1215] p-3 text-xs leading-relaxed text-[#f3e9ed] ring-1 ring-white/5">
            {html}
          </pre>
        </div>
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-ink">
            Version composant React / Next.js
          </summary>
          <div className="mt-2 mb-1 flex justify-end">
            <button
              type="button"
              className={buttonClass("secondary", "min-h-9 px-3")}
              onClick={() => copy("react", react)}
            >
              {copied === "react" ? "Copié ✓" : "Copier"}
            </button>
          </div>
          <pre className="max-h-80 overflow-auto rounded-xl bg-[#1a1215] p-3 text-xs leading-relaxed text-[#f3e9ed] ring-1 ring-white/5">
            {react}
          </pre>
        </details>
        <div>
          <Label htmlFor="direct-link">Lien direct (Instagram, Google, WhatsApp…)</Label>
          <div className="flex gap-2">
            <input
              id="direct-link"
              readOnly
              value={direct}
              className={inputClass}
              onFocus={(e) => e.currentTarget.select()}
            />
            <button type="button" className={buttonClass("secondary")} onClick={() => copy("link", direct)}>
              {copied === "link" ? "Copié ✓" : "Copier"}
            </button>
          </div>
        </div>
      </div>
      <div>
        <Label>Aperçu</Label>
        <div className="overflow-hidden rounded-2xl border border-line" style={{ background: look.bg }}>
          <iframe
            title="Aperçu du formulaire"
            src={src.replace("lang=auto", "lang=fr")}
            className="block h-[760px] w-full border-0"
          />
        </div>
      </div>
    </div>
  );
}
