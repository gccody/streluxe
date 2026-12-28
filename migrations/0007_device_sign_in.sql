CREATE TABLE device_sign_ins (
  code TEXT PRIMARY KEY,
  proof_hash TEXT NOT NULL UNIQUE,
  site TEXT NOT NULL,
  device TEXT NOT NULL,
  requester TEXT NOT NULL,
  expires INTEGER NOT NULL,
  approver TEXT REFERENCES sessions(token_hash) ON DELETE CASCADE
);
CREATE INDEX sign_in_expiry ON device_sign_ins(expires);
CREATE INDEX sign_in_requests ON device_sign_ins(requester, expires);
