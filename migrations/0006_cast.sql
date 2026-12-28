-- One receiver per session. Replacing a grant invalidates its previous URL.
CREATE TABLE cast_links (
  session_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
  ticket_hash TEXT NOT NULL UNIQUE,
  stream_id INTEGER NOT NULL REFERENCES streams(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX cast_by_stream ON cast_links(stream_id);
CREATE TRIGGER stop_cast_on_switch AFTER UPDATE OF adult ON sessions
BEGIN
  DELETE FROM cast_links WHERE session_hash=NEW.token_hash;
END;
