-- Instance-local credentials and opaque sessions, separate from Mira ID.
CREATE TABLE guanlan_owner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  app_id TEXT NOT NULL,
  account_id TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  must_change INTEGER NOT NULL DEFAULT 1 CHECK (must_change IN (0,1))
);
CREATE TABLE guanlan_owner_sessions (
  token_hash TEXT PRIMARY KEY,
  credential_version INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE guanlan_owner_throttle (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  window_at INTEGER NOT NULL,
  failures INTEGER NOT NULL,
  locked_until INTEGER NOT NULL
);
CREATE TABLE guanlan_app_secret (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  app_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  version INTEGER NOT NULL,
  rotated_at TEXT NOT NULL
);
