import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Every page is rendered per request (sessions, live reservations): no ISR, so no incremental cache.
export default defineCloudflareConfig();
