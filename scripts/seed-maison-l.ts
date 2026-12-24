/**
 * Adds Maison L, the first client restaurant. Idempotent: does nothing if the slug already exists.
 *
 *   node scripts/seed-maison-l.ts                      # local D1 (wrangler dev / preview)
 *   node scripts/seed-maison-l.ts --remote             # production D1
 *   node scripts/seed-maison-l.ts --remote \
 *     --website=https://restaurantmaisonl.fr \
 *     --allow=https://maison.example.workers.dev \     # extra site address allowed to show the form (repeatable)
 *     --owner=restaurateur@example.com                 # restaurateur account (activation link from /admin)
 *   (--persist-to=<dir> targets another local D1 state, used by the e2e server)
 *
 * Brevo settings (API key) are entered afterwards in /admin, never here.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const values = (name: string) =>
  args.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));

const origin = (url: string): string => {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`Not a web address: ${url}`);
  return u.origin;
};
const q = (v: string | null) => (v === null ? "NULL" : `'${v.replaceAll("'", "''")}'`);

const website = origin(values("website")[0] ?? "https://restaurantmaisonl.fr");
const allowed = [...new Set(values("allow").map(origin))].filter((o) => o !== website);
const owner = values("owner")[0]?.trim().toLowerCase() ?? null;
if (owner && !/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(owner)) throw new Error(`Invalid email: ${owner}`);

const lunch = { open: "12:00", close: "15:00" };
// Same table as the Maison L website (0 = Sunday): Monday dinner only, Sunday closes at 22:00.
const hours = {
  0: [lunch, { open: "19:00", close: "22:00" }],
  1: [{ open: "19:00", close: "22:30" }],
  2: [lunch, { open: "19:00", close: "23:00" }],
  3: [lunch, { open: "19:00", close: "23:00" }],
  4: [lunch, { open: "19:00", close: "23:00" }],
  5: [lunch, { open: "19:00", close: "23:00" }],
  6: [lunch, { open: "19:00", close: "23:00" }],
};
// 80 covers at once, a table is held 1h30, last booking 1h before closing.
const settings = {
  durationMin: 90,
  slotStepMin: 30,
  lastSlotBeforeCloseMin: 60,
  maxPartyOnline: 10,
  minLeadMin: 120,
  maxAdvanceDays: 60,
};

const statements = [
  "INSERT INTO clients (slug, name) VALUES ('maison-l', 'Maison L') ON CONFLICT DO NOTHING;",
  `INSERT INTO restaurants (client_id, slug, name, website, allowed_origins, capacity, hours, settings,
     reservation_email, reservation_phone, email_from, email_from_name, timezone)
   VALUES ((SELECT id FROM clients WHERE slug = 'maison-l'), 'maison-l', 'Maison L', ${q(website)}, ${q(JSON.stringify(allowed))}, 80, ${q(JSON.stringify(hours))},
     ${q(JSON.stringify(settings))}, 'restarantmaisonl@gmail.com', NULL, 'reservations@restaurantmaisonl.fr', 'Maison L', 'Europe/Paris')
   ON CONFLICT DO NOTHING;`,
];
if (owner) {
  statements.push(
    `INSERT INTO users (email) VALUES (${q(owner)}) ON CONFLICT (email) DO NOTHING;`,
    `INSERT INTO client_members (user_id, client_id, role)
     SELECT u.id, c.id, 'owner' FROM users u, clients c WHERE u.email = ${q(owner)} AND c.slug = 'maison-l'
     ON CONFLICT (user_id, client_id) DO NOTHING;`,
  );
}

const dir = mkdtempSync(join(tmpdir(), "seed-"));
const file = join(dir, "seed-maison-l.sql");
writeFileSync(file, `${statements.join("\n")}\n`);
const target = flag("remote") ? "--remote" : "--local";
console.log(
  `Maison L → ${target === "--remote" ? "production" : "local"} D1 (site ${website}${allowed.length ? `, + ${allowed.join(", ")}` : ""})`,
);
const persist = values("persist-to")[0];
const run = spawnSync(
  "npx",
  [
    "wrangler",
    "d1",
    "execute",
    "DB",
    target,
    `--file=${file}`,
    "--yes",
    ...(persist ? [`--persist-to=${persist}`] : []),
  ],
  {
    stdio: "inherit",
  },
);
rmSync(dir, { recursive: true, force: true });
if (run.status !== 0) process.exit(run.status ?? 1);
console.log(
  owner
    ? "Done. In /admin → Réservations → Maison L → Comptes, generate the activation link for the restaurateur."
    : "Done. Add the restaurateur's account in /admin → Réservations → Maison L → Comptes.",
);
