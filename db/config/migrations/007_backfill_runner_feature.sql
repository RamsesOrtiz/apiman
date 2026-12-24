-- Backfill the new 'runner' feature for all existing users (admins can revoke in Feature Access).
INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'runner', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;
