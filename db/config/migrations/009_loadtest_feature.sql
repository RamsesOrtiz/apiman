-- Backfill 'loadtest' feature for all existing users (default enabled per v7 policy).
INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'loadtest', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;
