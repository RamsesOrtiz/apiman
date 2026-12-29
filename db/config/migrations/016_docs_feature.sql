CREATE TABLE docs (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  font_size TEXT NOT NULL DEFAULT 'base' CHECK (font_size IN ('sm', 'base', 'lg', 'xl')),
  text_align TEXT NOT NULL DEFAULT 'left' CHECK (text_align IN ('left', 'center', 'right', 'justify')),
  text_color TEXT NOT NULL DEFAULT 'default' CHECK (text_color IN ('default', 'sky', 'emerald', 'amber', 'rose', 'violet', 'muted')),
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX docs_owner_idx ON docs(owner_user_id, is_pinned DESC, updated_at DESC);

CREATE TABLE doc_request_links (
  doc_id TEXT NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
  request_kind TEXT NOT NULL CHECK (request_kind IN ('rest', 'soap')),
  request_id TEXT NOT NULL,
  PRIMARY KEY (doc_id, request_kind, request_id)
);

-- Backfill 'docs' feature for all existing users (default enabled per standing policy).
INSERT OR IGNORE INTO user_feature_access (user_id, feature_key, granted_by, updated_at)
SELECT id, 'docs', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM users;
