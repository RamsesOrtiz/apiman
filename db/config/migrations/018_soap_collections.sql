CREATE TABLE soap_collections (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX soap_collections_owner_idx ON soap_collections(owner_user_id, sort_order ASC, name COLLATE NOCASE);

ALTER TABLE soap_saved_requests ADD COLUMN collection_id TEXT REFERENCES soap_collections(id) ON DELETE SET NULL;
