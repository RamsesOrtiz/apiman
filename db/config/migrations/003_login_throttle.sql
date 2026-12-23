CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  first_failed_at INTEGER NOT NULL,
  last_failed_at INTEGER NOT NULL,
  blocked_until INTEGER
);
CREATE INDEX login_attempts_blocked_idx ON login_attempts(blocked_until);
CREATE INDEX login_attempts_last_failed_idx ON login_attempts(last_failed_at);
