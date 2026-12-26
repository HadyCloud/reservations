/**
 * Dashboard pages: admin, restaurant space, sign-in pages, unsubscribe links. Not the booking form (/r/…), its
 * API, embed.js or the build assets, which restaurants' websites load and must keep loading from any address.
 */
const DASHBOARD = /^\/(?:$|(?:login|forgot|setup|invite|admin|app|desinscription)(?:\/|$))/;

/**
 * The platform's own address is PUBLIC_URL (https://locabey.com). A dashboard page opened on the old
 * *.workers.dev address of the same Worker moves there for good (301); the booking form keeps working on both,
 * so the integration code already pasted in restaurants' websites needs no change; www. goes to the bare domain, and
 * http:// to https://. Returns the target or null.
 */
export function canonicalRedirect(
  method: string,
  requestUrl: string,
  publicUrl: string | undefined,
): string | null {
  if (!publicUrl || (method !== "GET" && method !== "HEAD")) return null;
  let target: URL;
  let url: URL;
  try {
    target = new URL(publicUrl);
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  const moved = `${target.origin}${url.pathname}${url.search}`;
  // http://locabey.com → https://locabey.com, every page.
  if (url.host === target.host)
    return url.protocol === "http:" && target.protocol === "https:" ? moved : null;
  // www.locabey.com → locabey.com, every page.
  if (url.hostname === `www.${target.hostname}`) return moved;
  return url.hostname.endsWith(".workers.dev") && DASHBOARD.test(url.pathname) ? moved : null;
}
