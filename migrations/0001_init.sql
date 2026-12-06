-- Multi-restaurant reservations. Every business row carries restaurant_id.
-- Dates and minutes are the restaurant's local wall clock (restaurants.timezone).

CREATE TABLE restaurants (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  website TEXT NOT NULL,
  -- JSON array of extra origins allowed to embed the form (the website's origin is always allowed).
  allowed_origins TEXT NOT NULL DEFAULT '[]',
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  -- JSON {"0":[{"open":"12:00","close":"15:00"}], ... "6":[...]}, 0 = Sunday.
  hours TEXT NOT NULL,
  -- JSON, see src/lib/settings.ts (duration, slot step, last slot, party limit, lead time, advance).
  settings TEXT NOT NULL DEFAULT '{}',
  reservation_email TEXT NOT NULL,
  reservation_phone TEXT,
  email_from TEXT,
  email_from_name TEXT,
  -- The restaurant's own Brevo API key, AES-GCM encrypted with ENCRYPTION_KEY.
  brevo_key_enc TEXT,
  timezone TEXT NOT NULL DEFAULT 'Europe/Paris',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT,
  password_hash TEXT,
  is_platform_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE memberships (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
  PRIMARY KEY (user_id, restaurant_id)
);

-- Session and one-time tokens are stored as HMAC(SESSION_SECRET, token), never in clear.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE tokens (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('invite', 'reset')),
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  internal_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (restaurant_id, phone)
);

CREATE TABLE reservations (
  id INTEGER PRIMARY KEY,
  restaurant_id INTEGER NOT NULL REFERENCES restaurants (id) ON DELETE CASCADE,
  customer_id INTEGER NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  start_min INTEGER NOT NULL CHECK (start_min >= 0 AND start_min < 1440),
  duration_min INTEGER NOT NULL CHECK (duration_min > 0),
  party_size INTEGER NOT NULL CHECK (party_size > 0),
  note TEXT,
  lang TEXT NOT NULL DEFAULT 'fr',
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'no_show')),
  decline_reason TEXT,
  source TEXT NOT NULL CHECK (source IN ('web', 'phone')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX reservations_day ON reservations (restaurant_id, date, start_min);
CREATE INDEX reservations_status ON reservations (restaurant_id, status, date);
CREATE INDEX reservations_customer ON reservations (customer_id);

CREATE TABLE reservation_events (
  id INTEGER PRIMARY KEY,
  reservation_id INTEGER NOT NULL REFERENCES reservations (id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX reservation_events_reservation ON reservation_events (reservation_id);

-- Fixed-window counters for the public form and the login page.
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
