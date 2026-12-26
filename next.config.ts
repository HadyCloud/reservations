import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";

// Framing rules (frame-ancestors) depend on each restaurant's website, so they are set per request
// in worker.ts. These headers apply everywhere.
const securityHeaders = [
  // worker.ts moves http:// to https://; with this, browsers go straight to https:// for a year.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default config;

// `next dev`: exposes the wrangler bindings (local D1) to getCloudflareContext().
initOpenNextCloudflareForDev();
