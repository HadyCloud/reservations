-- Websites of the clients, and the menu their owners edit.
-- The published menu lives in the website's own repository (content/carte.json). This database only holds the
-- changes waiting to be published and the history of the publications. Additive only.

CREATE TABLE websites (
  id INTEGER PRIMARY KEY,
  -- One website per client.
  client_id INTEGER NOT NULL UNIQUE REFERENCES clients (id) ON DELETE CASCADE,
  -- Origin of the public website ("https://www.maison-l.fr").
  public_url TEXT NOT NULL,
  -- "owner/name" on GitHub. NULL: the website is only listed, its menu is not connected yet.
  repo TEXT,
  branch TEXT NOT NULL DEFAULT 'main',
  -- 1: the client has the "Ma carte" tab. Before that, only the platform admin can open it.
  menu_open INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE menu_drafts (
  website_id INTEGER PRIMARY KEY REFERENCES websites (id) ON DELETE CASCADE,
  -- The published menu the draft starts from: its commit, the git id of the file and its content (JSON).
  base_commit TEXT NOT NULL,
  base_blob TEXT NOT NULL,
  base TEXT NOT NULL,
  -- The menu with the changes not online yet (JSON). Same as `base` when there are none.
  content TEXT NOT NULL,
  -- Goes up with every save, so that two saves at the same moment cannot erase each other.
  revision INTEGER NOT NULL DEFAULT 1,
  -- Number of texts of `base` waiting for a translation.
  untranslated INTEGER NOT NULL DEFAULT 0,
  -- Last comparison with GitHub (ms).
  checked_at INTEGER NOT NULL
);

-- Photos added to the draft, until the publication moves them to the repository. Base64 JPEG, as GitHub takes them.
CREATE TABLE menu_photos (
  id TEXT PRIMARY KEY,
  website_id INTEGER NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  small TEXT NOT NULL,
  large TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX menu_photos_website ON menu_photos (website_id, created_at);

CREATE TABLE menu_publications (
  -- Also written in public/carte-photos/version.json: the website serving this number means it is online.
  id INTEGER PRIMARY KEY,
  website_id INTEGER NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('menu', 'translations', 'test')),
  -- Known here only: the commits, often public, carry no name.
  user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  -- Commit of the publication, and the one just before it (to go back to). NULL until GitHub has accepted it.
  commit_sha TEXT,
  parent_sha TEXT,
  -- JSON array of sentences, in French.
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'building' CHECK (status IN ('building', 'live', 'failed')),
  -- When failed: 'github' (refused), 'build' (failed), 'no_build' (never started), 'not_live' (built, not visible).
  error TEXT,
  -- Page of the build on Cloudflare.
  details_url TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX menu_publications_website ON menu_publications (website_id, id);

-- The platform's own GitHub App (one row), created from the admin and installed on the websites' repositories.
CREATE TABLE github_app (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  app_id INTEGER NOT NULL,
  slug TEXT NOT NULL,
  -- AES-GCM encrypted with ENCRYPTION_KEY.
  private_key_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
