CREATE TABLE user_feature_access (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL,
  granted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, feature_key)
);

CREATE INDEX user_feature_access_feature_idx ON user_feature_access(feature_key);

-- Backfill all existing users so upgrades never lock accounts out.
INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'workbench', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;

INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'compare', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;

INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'webtoken', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;
