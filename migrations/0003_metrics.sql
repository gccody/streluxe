-- One row per source, UTC day and event. No session, viewer or title identifiers.
CREATE TABLE playback_metrics (
  day TEXT NOT NULL,
  source TEXT NOT NULL,
  event TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  total_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source, event)
);
