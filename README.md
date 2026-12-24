# Réservations

The platform of the restaurants whose websites we build: their online bookings, and the menu shown on their website.
One platform, many restaurants:

- **Booking form** (`/r/<slug>`), kept short: date, guests and time (a list), then *Prénom et nom* and *Email*
  (the only mandatory contact fields, marked with *), phone number and note optional. The time list only ever says
  **Midi** (before 16:00) and **Soir**: how a restaurant splits its services in the hours editor is its own business.
  It is shown inside the restaurant's own website through a small code snippet (iframe that sizes itself), or
  opened as a direct link (Instagram, Google, WhatsApp). French, English, Arabic (RTL).
- **Restaurant space** (`/app/<slug>`, phone-first): online bookings land confirmed (or as requests to accept or refuse,
  if automatic confirmation is turned off), day-by-day planning with a calendar,
  filters (Tout · En attente · À venir · Terminées · Annulées), customer sheets, edits, phone bookings, settings.
  Customers are told by email (the restaurant's own Brevo account) or by a one-tap SMS / WhatsApp message.
- **Menu** (`/app/<slug>/carte`, tab *Ma carte*, phone-first): the restaurateur changes the dishes of their website
  (photo, name, description, prices, extras, order, sold out) and publishes when ready. See *Menus of the websites*.
- **Platform admin** (`/admin`, us), one section per service. *Réservations* (`/admin/reservations`): add a client
  restaurant (name, website, capacity, hours, reservation email and phone, its Brevo settings, the restaurateur's
  account) and get the code to paste into its website. *Sites web* (`/admin/sites`): every website we make, its
  publications, and the texts to translate.

A **client** (`clients`) is one establishment: it owns its accounts (`client_members`) and has one or more services.
The restaurateur has a single account, and their space (`/app/<slug>`) shows the tabs of the services they have. An
*Équipe* account only gets the bookings.

Maison L (Lille) is the first restaurant.

## Stack

Next.js 16 (App Router) on Cloudflare Workers through OpenNext, Cloudflare D1 (SQLite, EU), Tailwind 4, zod.
Emails through each restaurant's Brevo account, menus published through GitHub. No other service.

The code is split so that each service stays on its own:

| Path | What |
|---|---|
| `src/core` | Shared by every service: clients and their accounts, sessions, invitations, encryption, rate limits, clean-up, and the shared components (`src/core/components`) |
| `src/modules/reservations` | The booking service: times and capacity (`slots.ts`, `capacity.ts`: pure, unit-tested), SQL (`repo.ts`: every business query is scoped by `restaurant_id`), emails, thank-you emails, GDPR |
| `src/modules/websites` | The menus: format of the file (`menu.ts`), changes and merges (`changes.ts`, `edit.ts`: pure, unit-tested), GitHub (`github.ts`), from the draft to the public website (`publish.ts`), SQL (`repo.ts`: every query about a menu is scoped by `website_id`) |
| `src/app/r/[slug]` | Public booking form (+ `public/embed.js`, the loader pasted in websites) |
| `src/app/api/r/[slug]` | Availability and booking API used by the form |
| `src/app/app/[slug]` | Client's space: the layout picks the tabs from the client's services |
| `src/app/admin` | Platform admin: one folder per section, plus the accounts card they share (`AccountsCard.tsx`) |
| `src/app/globals.css`, `src/core/components/ui.tsx` | Design ("Bordeaux & crème"): colour tokens (linen background, cream sections, bordeaux accents), shared components. The public form keeps the restaurant's colours |
| `migrations/` | D1 schema (applied on every deploy) |
| `worker.ts` | Wraps the OpenNext worker: per-restaurant framing rules (`frame-ancestors`) and the monthly cron |

**`src/core` never imports a module, and a module never imports another one**: only the pages (`src/app`) and
`worker.ts` put them together. `pnpm lint` refuses anything else (`noRestrictedImports` in `biome.json`).

### Rules worth knowing

- **Confirmation**: online bookings are confirmed at once by default: the customer gets the confirmation email and
  the restaurant a "nouvelle réservation" email. Réglages → *Confirmer automatiquement* off turns them into requests
  that the restaurant accepts or refuses (the customer first gets "demande reçue", then the answer).
- **Capacity**: a booking holds its covers for the table duration (Maison L: 1h30). A time is offered only if, at
  every moment of the stay, pending + confirmed covers plus the new party stay within capacity (Maison L: 80). The
  check and the insert are one SQL statement, so two customers can never take the same last seats. The restaurant
  can force a phone booking beyond capacity.
- **Times**: from opening to closing minus the last-booking margin (1h by default), every 30 min; at least 2h ahead,
  at most 60 days ahead; online parties up to 10. All editable per restaurant in Réglages.
- **Framing**: the form only displays on the restaurant's declared website (with or without `www`) and the extra
  addresses listed in its admin sheet. Every other page refuses to be framed.
- **Anti-spam**: honeypot field, rate limits (per IP, max 3 upcoming online bookings per phone number or email), optional Cloudflare
  Turnstile.
- **After the visit** (admin → restaurant sheet → *Après la visite*): every day at 10:00 UTC (11:00 in Paris in
  winter), each customer of yesterday's confirmed bookings who left an email gets a thank-you email from the
  restaurant with its Google review link. Nothing is offered in return (Google forbids incentivised reviews). The
  email carries a signed unsubscribe link, confirmed with a button so that mail scanners cannot trigger it. The
  restaurateur only sees "Client remercié par email" in the booking's history, and the booking form's privacy note
  mentions the email when it is on. It needs the `PUBLIC_URL` secret (links in the email).
- **Special nights** (admin → restaurant sheet → *Bouton spécial*, e.g. "Open Wings"): the admin names the button and
  sets its hours once; the restaurant owner adds the dates in Réglages. As long as a date is coming up, the form
  shows a choice "Réservation classique | Open Wings": the special one lists only those dates and the night's times.
  On those dates, during those hours, only special bookings are taken (lunch stays regular); they share the
  restaurant's capacity and carry the night's name (badge in the restaurant space, "Formule" line in the emails).
- **GDPR**: customers with no booking for 3 years are anonymised by a monthly cron (1st of the month, 03:00 UTC).

### Menus of the websites

Each website reads its menu from **`content/carte.json`** in its own GitHub repository, when it is built. The format is
the zod schema of `src/modules/websites/menu.ts`; [docs/carte.md](docs/carte.md) explains it, with the code a new
website starts from. The platform writes that file and `public/carte-photos/`, nothing else (`commitFiles` refuses any
other path). The file can still be changed by hand: the platform always starts again from the version on GitHub.

```
Ma carte → draft (D1) → Publier → one commit → Cloudflare builds the website → online
```

- **Online** is checked on the public website: every publication writes its number in
  `public/carte-photos/version.json`, and it is online once the website serves that number. A failed build, or nothing
  after 15 minutes, shows as a failure to the restaurateur and in the admin; the website keeps its former menu.
- **Same dish changed on both sides** (draft and GitHub): each piece of information comes from the side that changed
  it; if both changed the same one, the restaurateur chooses.
- **Languages**: the restaurateur writes in French. A new or changed text shows in French in every language until the
  admin translates it (*Traduire*); the former translation is suggested. Prices never touch the translations.
- **Limits**: a dish of the home page (`featured`) can be neither hidden nor deleted by the client; a price that moves
  by more than half has to be confirmed; 10 new photos per publication, 10 publications an hour.
- **Privacy**: the repositories are often public, so commits carry no name and no email (who published is only in D1).
  Photos are resized in the browser, which drops their metadata, and refused by the server if some is left.

## Local development

```bash
pnpm install
pnpm db:migrate:local
pnpm seed:maison-l          # Maison L with its real hours, 80 covers, 1h30
pnpm dev                    # http://localhost:3000/setup  (code: dev-setup)
```

`next dev` works without any secret (development fallbacks). To run the real Workers build locally
(`pnpm cf:preview`, http://localhost:8787), create a `.dev.vars` file (git-ignored):

```
SESSION_SECRET=<random string>
ENCRYPTION_KEY=<32 random bytes, base64>
SETUP_TOKEN=<any code>
```

## Tests

```bash
pnpm typecheck && pnpm lint && pnpm test   # unit tests (real SQLite engine for the SQL)
pnpm cf:build && pnpm e2e                  # end to end on the Workers build, fresh local D1
```

The end-to-end test tells the whole story: admin set-up, a restaurant and its restaurateur, a booking from a fake
restaurant website through the embed code, acceptance, refusal, capacity, isolation between restaurants. A second one
follows a menu from the restaurateur's phone to the website, with a local stand-in for GitHub, Cloudflare's builds and
the public website (`tests/fake-github.ts`).
`PW_CHROMIUM=/path/to/chrome` uses a Chromium already installed on the machine.

## Deploy (Cloudflare, once)

1. **Database** (EU):
   ```bash
   npx wrangler d1 create reservations --jurisdiction eu
   ```
   Put the printed `database_id` in `wrangler.jsonc` and commit.
2. **Worker**: Cloudflare → Workers & Pages → Create → Import a repository → `HadyCloud/reservations`.
   - Project name: `reservations` (must match `name` in `wrangler.jsonc`)
   - Build command: `npx opennextjs-cloudflare build`
   - Deploy command: `npx wrangler d1 migrations apply DB --remote && npx opennextjs-cloudflare deploy`

   Every push to `main` then deploys, migrations included. If the migration step is refused (token without D1
   rights), run `migrations/0001_init.sql` once in the D1 console of the dashboard.
3. **Secrets**: Worker → Settings → Variables and Secrets (type *Secret*):

   | Name | Value |
   |---|---|
   | `ENCRYPTION_KEY` | 32 random bytes, base64 (encrypts the restaurants' Brevo keys and the key of the GitHub App; never change it, or re-enter every key) |
   | `SESSION_SECRET` | long random string |
   | `SETUP_TOKEN` | any code, used once to create the admin account |
   | `PUBLIC_URL` | the platform address, `https://locabey.com` (links in emails, integration code; dashboard pages opened on the `*.workers.dev` address redirect there) |
   | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | optional, from Cloudflare → Turnstile (widget for the platform's domain) |

   Random values without installing anything, in any browser console:
   `btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))`
4. **Admin account**: open `/setup`, enter `SETUP_TOKEN`, choose your email and password. `/setup` locks itself
   once an admin exists.
5. **Own address** (`locabey.com`, domain bought at Namecheap): Cloudflare → *Add a domain* → `locabey.com`
   (Free plan), then at Namecheap → Domain List → *Manage* → *Nameservers* → *Custom DNS* with the two Cloudflare
   nameservers. Once Cloudflare shows the domain *Active*: Worker → Settings → *Domains & Routes* → *Add* →
   *Custom domain* → `locabey.com` and `www.locabey.com` (redirected to `locabey.com`; DNS record and certificate are created automatically), and set `PUBLIC_URL`
   to `https://locabey.com`. If Turnstile is used, add `locabey.com` to the widget's hostnames. The booking
   form, its API and `embed.js` keep answering on the `*.workers.dev` address, so integration code already pasted
   in restaurants' websites keeps working.

## Adding a restaurant

1. `/admin` → *Réservations* → **Nouveau restaurant**: name, website, capacity, hours, reservation email (receives the requests and
   the customers' replies), phone (optional), restaurateur's email. For Maison L you can instead run
   `pnpm seed:maison-l --remote --allow=<site preview address>` and add the restaurateur in its sheet.
2. **Emails**: in the restaurant's Brevo account, add and validate the sender address (menu Expéditeurs), create an
   API key (SMTP & API → Clés API, it starts with `xkeysib-`), and paste both in the restaurant's sheet. Use
   **Envoyer un email de test**. The key is stored encrypted and never shown again. Until then, bookings work and
   the restaurateur informs customers by SMS in one tap. A `@gmail.com` sender sent through Brevo lands in spam more
   often: authenticating a domain in Brevo (3 DNS records, no mailbox needed) fixes it.
3. **Restaurateur**: they receive an activation link by email (or the admin copies it from the sheet and sends it).
4. **Website**: copy the code from the sheet (HTML snippet, React component, or direct link) where the section must
   appear. For the Maison L website, set the build variable `NEXT_PUBLIC_RESERVATIONS_URL` to the platform address.

## Adding a website

The website must read its menu from `content/carte.json`: see [docs/carte.md](docs/carte.md).

1. **GitHub** (once for the platform): `/admin/sites` → **Connecter GitHub**. GitHub creates an App of our own, whose
   key comes back encrypted into the database. Then choose the repositories of the websites (*Choisir les repos*): the
   App can only touch those. Come back to the same page to add one later.
2. **Website**: *Sites web* → **Nouveau site**: name (or an existing client), public address, repository, branch that
   Cloudflare deploys, restaurateur's email. Without a repository the website is only listed.
3. **Tester la mise en ligne**, in its sheet: sends a commit that changes nothing for the visitors and shows whether it
   reaches the public website. If it does not, the Worker or Pages project is not connected to the repository
   (Cloudflare → the project → Settings → Builds).
4. Tick **Le client peut modifier sa carte** once the test is online: the *Ma carte* tab appears in the client's space.
5. **Restaurateur**: without bookings there is no Brevo account to write from, so the admin copies the activation link
   from the sheet and sends it. The same goes for a forgotten password.
