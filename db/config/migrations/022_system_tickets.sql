CREATE TABLE support_tickets_new (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  ticket_type TEXT NOT NULL DEFAULT 'support'
    CHECK (ticket_type IN ('support', 'registration', 'password_reset')),
  metadata_json TEXT,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'answered', 'resolved', 'closed_unsolved', 'closed', 'deleted')),
  status_message TEXT,
  message_count INTEGER NOT NULL DEFAULT 1 CHECK (message_count BETWEEN 1 AND 10),
  last_actor_role TEXT NOT NULL DEFAULT 'user' CHECK (last_actor_role IN ('user', 'admin', 'system')),
  closed_at TEXT,
  closed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  deleted_at TEXT,
  deleted_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO support_tickets_new (
  id, owner_user_id, ticket_type, metadata_json, title, status, status_message,
  message_count, last_actor_role, closed_at, closed_by_user_id, deleted_at, deleted_by_user_id,
  created_at, updated_at
)
SELECT
  id, owner_user_id, 'support', NULL, title, status, status_message,
  message_count, last_actor_role, closed_at, closed_by_user_id, deleted_at, deleted_by_user_id,
  created_at, updated_at
FROM support_tickets;

DROP TABLE support_tickets;
ALTER TABLE support_tickets_new RENAME TO support_tickets;

CREATE INDEX support_tickets_owner_idx ON support_tickets(owner_user_id, updated_at DESC);
CREATE INDEX support_tickets_status_idx ON support_tickets(status, updated_at DESC);
CREATE INDEX support_tickets_type_status_idx ON support_tickets(ticket_type, status);

CREATE TABLE ticket_messages_new (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_role TEXT NOT NULL CHECK (author_role IN ('admin', 'user', 'system')),
  author_display_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO ticket_messages_new (
  id, ticket_id, author_user_id, author_role, author_display_name, body, created_at
)
SELECT
  id, ticket_id, author_user_id, author_role, author_display_name, body, created_at
FROM ticket_messages;

DROP TABLE ticket_messages;
ALTER TABLE ticket_messages_new RENAME TO ticket_messages;

CREATE INDEX ticket_messages_ticket_idx ON ticket_messages(ticket_id, created_at ASC);

CREATE TABLE public_request_attempts (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
