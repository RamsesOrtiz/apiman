CREATE TABLE soap_saved_requests (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('GET','POST')),
  url TEXT NOT NULL,
  wsdl_url TEXT,
  headers_json TEXT NOT NULL DEFAULT '[]',
  auth_encrypted TEXT,
  body TEXT NOT NULL DEFAULT '',
  allow_private_network INTEGER NOT NULL DEFAULT 0 CHECK (allow_private_network IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX soap_saved_owner_idx ON soap_saved_requests(owner_user_id, updated_at DESC);

CREATE TABLE soap_history (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('GET','POST')),
  url TEXT NOT NULL,
  wsdl_url TEXT,
  headers_json TEXT NOT NULL DEFAULT '[]',
  auth_encrypted TEXT,
  body TEXT NOT NULL DEFAULT '',
  allow_private_network INTEGER NOT NULL DEFAULT 0 CHECK (allow_private_network IN (0,1)),
  response_status INTEGER NOT NULL,
  response_status_text TEXT NOT NULL DEFAULT '',
  response_time_ms INTEGER NOT NULL DEFAULT 0,
  response_size_bytes INTEGER NOT NULL DEFAULT 0,
  response_headers_json TEXT NOT NULL DEFAULT '{}',
  response_body TEXT NOT NULL DEFAULT '',
  response_body_truncated INTEGER NOT NULL DEFAULT 0 CHECK (response_body_truncated IN (0,1)),
  created_at TEXT NOT NULL
);

CREATE INDEX soap_history_owner_idx ON soap_history(owner_user_id, created_at DESC);

CREATE TABLE soap_snapshots (
  id TEXT PRIMARY KEY,
  soap_request_id TEXT NOT NULL REFERENCES soap_saved_requests(id) ON DELETE CASCADE,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  headers_json TEXT NOT NULL DEFAULT '{}',
  body TEXT NOT NULL DEFAULT '',
  body_truncated INTEGER NOT NULL DEFAULT 0 CHECK (body_truncated IN (0,1)),
  created_at TEXT NOT NULL
);

CREATE INDEX soap_snapshots_req_idx ON soap_snapshots(soap_request_id, created_at DESC);
