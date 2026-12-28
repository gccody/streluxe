-- Accounts are reserved by the owner before a link is issued.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  invite_hash TEXT UNIQUE,
  invite_until INTEGER,
  key_hash TEXT UNIQUE,
  CHECK (key_hash IS NULL OR invite_hash IS NULL)
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_by_account ON sessions(account_id);
CREATE INDEX sessions_by_expiry ON sessions(expires);
CREATE TABLE viewer_data (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY (account_id, field)
);
