CREATE TABLE response_snapshots (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES saved_requests(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  headers_json TEXT NOT NULL DEFAULT '{}',
  body TEXT NOT NULL DEFAULT '',
  body_truncated INTEGER NOT NULL DEFAULT 0 CHECK (body_truncated IN (0,1)),
  created_at TEXT NOT NULL
);

CREATE INDEX response_snapshots_req_idx ON response_snapshots(request_id, created_at DESC);
