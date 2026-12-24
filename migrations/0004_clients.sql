-- A client of the platform: one establishment, one account space, one or more services (bookings today, website
-- next). Accounts now belong to a client instead of a restaurant.
-- Additive only: `memberships` stays as it is, so that the previous version of the app still works.
CREATE TABLE clients (
  id INTEGER PRIMARY KEY,
  -- Address of the client's space: /app/<slug>.
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 'staff' only has access to the bookings, without the settings.
CREATE TABLE client_members (
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  client_id INTEGER NOT NULL REFERENCES clients (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
  PRIMARY KEY (user_id, client_id)
);
CREATE INDEX client_members_client ON client_members (client_id);

ALTER TABLE restaurants ADD COLUMN client_id INTEGER REFERENCES clients (id);

-- Every existing restaurant becomes a client, with the same accounts.
INSERT INTO clients (id, slug, name, created_at) SELECT id, slug, name, created_at FROM restaurants;
UPDATE restaurants SET client_id = id;
INSERT INTO client_members (user_id, client_id, role) SELECT user_id, restaurant_id, role FROM memberships;

-- One booking service per client.
CREATE UNIQUE INDEX restaurants_client ON restaurants (client_id);
