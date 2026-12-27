CREATE TABLE monitors (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  saved_request_id TEXT NOT NULL REFERENCES saved_requests(id) ON DELETE CASCADE,
  environment_id TEXT REFERENCES environments(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  interval_sec INTEGER NOT NULL DEFAULT 60 CHECK (interval_sec BETWEEN 30 AND 3600),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  last_status INTEGER,
  last_time_ms INTEGER,
  last_outcome TEXT CHECK (last_outcome IN ('passed', 'failed', 'error')),
  last_checked_at TEXT,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX monitors_owner_idx ON monitors(owner_user_id, created_at DESC);

CREATE TABLE monitor_runs (
  id TEXT PRIMARY KEY,
  monitor_id TEXT NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  status_code INTEGER,
  time_ms INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL CHECK (outcome IN ('passed', 'failed', 'error')),
  error TEXT,
  checked_at TEXT NOT NULL
);

CREATE INDEX monitor_runs_monitor_idx ON monitor_runs(monitor_id, checked_at DESC);

-- Backfill 'monitors' feature for all existing users (default enabled per standing policy).
INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'monitors', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;
