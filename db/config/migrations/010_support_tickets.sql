CREATE TABLE support_tickets (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'answered', 'resolved', 'closed_unsolved', 'closed', 'deleted')),
  status_message TEXT,
  message_count INTEGER NOT NULL DEFAULT 1 CHECK (message_count BETWEEN 1 AND 10),
  last_actor_role TEXT NOT NULL DEFAULT 'user' CHECK (last_actor_role IN ('user', 'admin')),
  closed_at TEXT,
  closed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  deleted_at TEXT,
  deleted_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX support_tickets_owner_idx ON support_tickets(owner_user_id, updated_at DESC);
CREATE INDEX support_tickets_status_idx ON support_tickets(status, updated_at DESC);

CREATE TABLE ticket_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_role TEXT NOT NULL CHECK (author_role IN ('admin', 'user')),
  author_display_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX ticket_messages_ticket_idx ON ticket_messages(ticket_id, created_at ASC);

CREATE TABLE ticket_reads (
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at TEXT NOT NULL,
  PRIMARY KEY (ticket_id, user_id)
);
