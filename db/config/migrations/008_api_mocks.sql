CREATE TABLE mock_endpoints (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS')),
  status_code INTEGER NOT NULL DEFAULT 200 CHECK (status_code BETWEEN 100 AND 599),
  headers_json TEXT NOT NULL DEFAULT '[]',
  body TEXT NOT NULL DEFAULT '',
  delay_ms INTEGER NOT NULL DEFAULT 0 CHECK (delay_ms BETWEEN 0 AND 5000),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  hit_count INTEGER NOT NULL DEFAULT 0,
  last_called_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX mock_endpoints_owner_idx ON mock_endpoints(owner_user_id);
CREATE UNIQUE INDEX mock_endpoints_owner_method_name_idx ON mock_endpoints(owner_user_id, method, name COLLATE NOCASE);

-- Backfill 'mocks' feature for all existing users.
INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'mocks', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;
