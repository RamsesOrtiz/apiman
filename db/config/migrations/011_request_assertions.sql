CREATE TABLE request_assertions (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES saved_requests(id) ON DELETE CASCADE,
  target TEXT NOT NULL CHECK (target IN ('status', 'timeMs', 'header', 'bodyContains', 'jsonPath')),
  property TEXT,
  operator TEXT NOT NULL CHECK (operator IN ('eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'notContains', 'exists')),
  expected TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX request_assertions_req_idx ON request_assertions(request_id, sort_order);
