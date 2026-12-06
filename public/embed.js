/*!
 * Reservation section loader.
 * <div data-resa="maison-l" data-lang="fr" data-accent="#2e431a"></div>
 * <script src="https://<platform>/embed.js" async></script>
 * Optional: data-bg, data-fg, data-radius (px), data-font (Google Fonts name), data-lang="auto", data-title.
 */
(() => {
  const script = document.currentScript;
  const origin = script ? new URL(script.src).origin : "";
  const frames = [];

  function mount(el) {
    if (el.getAttribute("data-resa-mounted")) return;
    el.setAttribute("data-resa-mounted", "1");
    const slug = el.getAttribute("data-resa");
    let lang = el.getAttribute("data-lang") || "auto";
    if (lang === "auto") lang = (document.documentElement.lang || "fr").slice(0, 2);
    const q = new URLSearchParams({ embed: "1", lang });
    for (const k of ["accent", "bg", "fg", "radius", "font"]) {
      const v = el.getAttribute(`data-${k}`);
      if (v) q.set(k, v.replace("#", ""));
    }
    const iframe = document.createElement("iframe");
    iframe.src = `${origin}/r/${encodeURIComponent(slug)}?${q.toString()}`;
    iframe.title = el.getAttribute("data-title") || "Réservation";
    iframe.loading = "lazy";
    iframe.style.cssText =
      "display:block;width:100%;border:0;min-height:520px;background:transparent;color-scheme:light";
    iframe.setAttribute("allowtransparency", "true");
    el.appendChild(iframe);
    frames.push(iframe);
  }

  window.addEventListener("message", (e) => {
    if (e.origin !== origin || !e.data || typeof e.data !== "object") return;
    const frame = frames.find((f) => f.contentWindow === e.source);
    if (!frame) return;
    if (e.data.type === "resa:height" && typeof e.data.height === "number") {
      frame.style.height = `${Math.ceil(e.data.height)}px`;
      frame.style.minHeight = "0";
    } else if (e.data.type === "resa:sent" && frame.getBoundingClientRect().top < 0) {
      frame.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  function init() {
    for (const el of document.querySelectorAll("[data-resa]")) mount(el);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
