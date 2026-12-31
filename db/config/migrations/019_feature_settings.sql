CREATE TABLE feature_settings (
  feature_key TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO feature_settings (feature_key, sort_order, updated_at) VALUES
  ('workbench', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('runner',    1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('loadtest',  2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('monitors',  3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('soap',      4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('mocks',     5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('compare',   6, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('webtoken',  7, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('docs',      8, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
