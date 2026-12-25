-- Stream metadata resolved from the documented providers, site backends and list sources.
CREATE TABLE IF NOT EXISTS streams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  media_key TEXT NOT NULL,
  media_type TEXT NOT NULL,
  tmdb_id INTEGER NOT NULL,
  season INTEGER,
  episode INTEGER,
  source TEXT NOT NULL,
  provider TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  quality INTEGER NOT NULL DEFAULT 0,
  quality_label TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'hls',
  url TEXT NOT NULL,
  headers TEXT NOT NULL DEFAULT '{}',
  size INTEGER,
  duration REAL,
  bandwidth INTEGER,
  width INTEGER,
  height INTEGER,
  checked_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(media_key, source, url)
);

CREATE INDEX IF NOT EXISTS idx_streams_media_key
  ON streams(media_key, quality DESC, id);

-- Last resolution attempt per title/season/episode.
CREATE TABLE IF NOT EXISTS resolve_state (
  media_key TEXT PRIMARY KEY,
  resolved_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  errors TEXT NOT NULL DEFAULT '[]'
);

-- Configurable list sources: directory index, M3U, static list, or HTML scraper.
CREATE TABLE IF NOT EXISTS list_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'index',
  url TEXT,
  headers TEXT NOT NULL DEFAULT '{}',
  max_depth INTEGER NOT NULL DEFAULT 4,
  config TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS list_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  headers TEXT NOT NULL DEFAULT '{}',
  quality INTEGER NOT NULL DEFAULT 0,
  scanned_at INTEGER NOT NULL,
  UNIQUE(source_id, url),
  FOREIGN KEY(source_id) REFERENCES list_sources(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_list_items_source
  ON list_items(source_id);

CREATE TABLE IF NOT EXISTS list_scans (
  source_id INTEGER PRIMARY KEY,
  scanned_at INTEGER NOT NULL,
  item_count INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  FOREIGN KEY(source_id) REFERENCES list_sources(id) ON DELETE CASCADE
);
