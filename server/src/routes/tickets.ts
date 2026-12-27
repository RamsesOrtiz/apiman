import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getUserById, writeAudit } from '../auth.js';
import { db } from '../db.js';
import { apiError, isPlainObject, parseBody, ticketsMaxOpenPerUser } from './shared.js';

type TicketStatus = 'open' | 'answered' | 'resolved' | 'closed_unsolved' | 'closed' | 'deleted';

const ALLOWED_STATUS_UPDATES = new Set<Exclude<TicketStatus, 'deleted'>>([
  'open',
  'answered',
  'resolved',
  'closed_unsolved',
  'closed',
]);
const ALLOWED_STATUS_FILTERS = new Set<TicketStatus>([
  'open',
  'answered',
  'resolved',
  'closed_unsolved',
  'closed',
  'deleted',
]);
const CLOSED_STATUSES = new Set<TicketStatus>(['resolved', 'closed_unsolved', 'closed', 'deleted']);
const MAX_TITLE_LEN = 120;
const MAX_MESSAGE_LEN = 4000;
const MAX_STATUS_MESSAGE_LEN = 500;
const MAX_MESSAGES_PER_TICKET = 10;

interface TicketRow {
  id: string;
  ownerUserId: string;
  ownerUsername: string | null;
  ownerDisplayName: string | null;
  title: string;
  status: TicketStatus;
  statusMessage: string | null;
  messageCount: number;
  lastActorRole: 'user' | 'admin';
  closedAt: string | null;
  closedByDisplayName: string | null;
  deletedAt: string | null;
  deletedByDisplayName: string | null;
  createdAt: string;
  updatedAt: string;
  lastReadAt: string | null;
}

interface TicketMessageRow {
  id: string;
  ticketId: string;
  authorUserId: string | null;
  authorRole: 'admin' | 'user';
  authorDisplayName: string;
  body: string;
  createdAt: string;
}

function isUnread(row: { status: TicketStatus; lastActorRole: 'user' | 'admin'; updatedAt: string; lastReadAt: string | null }, isAdmin: boolean): boolean {
  if (row.status === 'deleted') return false;
  const expectedActor = isAdmin ? 'user' : 'admin';
  if (row.lastActorRole !== expectedActor) return false;
  return !row.lastReadAt || row.updatedAt > row.lastReadAt;
}

function formatTicketSummary(row: TicketRow, isAdmin: boolean) {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    ownerUsername: row.ownerUsername,
    ownerDisplayName: row.ownerDisplayName,
    title: row.title,
    status: row.status,
    statusMessage: row.statusMessage,
    messageCount: row.messageCount,
    maxMessages: MAX_MESSAGES_PER_TICKET,
    lastActorRole: row.lastActorRole,
    closedAt: row.closedAt,
    closedByDisplayName: row.closedByDisplayName,
    deletedAt: row.deletedAt,
    deletedByDisplayName: row.deletedByDisplayName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    unread: isUnread(row, isAdmin),
  };
}

function upsertRead(ticketId: string, userId: string, timestamp: string): void {
  db.prepare(
    `INSERT INTO ticket_reads (ticket_id, user_id, last_read_at)
     VALUES (?, ?, ?)
     ON CONFLICT(ticket_id, user_id) DO UPDATE SET last_read_at = excluded.last_read_at`,
  ).run(ticketId, userId, timestamp);
}

/**
 * Registers Support Ticket routes for ALL authenticated users (independent of `workbench` feature).
 * Strictly text-only JSON (no uploads). Admin delete is a soft delete hidden from regular users.
 */
export function registerTicketRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  api.get('/tickets/unread-count', (c) => {
    const uid = c.get('userId');
    const actor = getUserById(uid);
    if (!actor) return apiError(c, 'Authentication required.', 401);
    const isAdmin = actor.role === 'admin';

    const row = isAdmin
      ? (db
          .prepare(
            `SELECT COUNT(*) AS count
             FROM support_tickets t
             LEFT JOIN ticket_reads r ON r.ticket_id = t.id AND r.user_id = ?
             WHERE t.status != 'deleted'
               AND t.last_actor_role = 'user'
               AND (r.last_read_at IS NULL OR t.updated_at > r.last_read_at)`,
          )
          .get(uid) as { count: number })
      : (db
          .prepare(
            `SELECT COUNT(*) AS count
             FROM support_tickets t
             LEFT JOIN ticket_reads r ON r.ticket_id = t.id AND r.user_id = ?
             WHERE t.owner_user_id = ?
               AND t.status != 'deleted'
               AND t.last_actor_role = 'admin'
               AND (r.last_read_at IS NULL OR t.updated_at > r.last_read_at)`,
          )
          .get(uid, uid) as { count: number });

    return c.json({ count: row.count });
  });

  api.get('/tickets', (c) => {
    const uid = c.get('userId');
    const actor = getUserById(uid);
    if (!actor) return apiError(c, 'Authentication required.', 401);
    const isAdmin = actor.role === 'admin';

    const statusParam = c.req.query('status')?.trim();
    if (statusParam && !ALLOWED_STATUS_FILTERS.has(statusParam as TicketStatus)) {
      return apiError(c, 'Invalid ticket status filter.');
    }
    if (!isAdmin && statusParam === 'deleted') {
      return c.json({ items: [], maxOpenPerUser: ticketsMaxOpenPerUser(), maxMessages: MAX_MESSAGES_PER_TICKET });
    }

    const clauses: string[] = [];
    const params: unknown[] = [uid];

    if (!isAdmin) {
      clauses.push('t.owner_user_id = ?');
      params.push(uid);
      clauses.push("t.status != 'deleted'");
    }
    if (statusParam) {
      clauses.push('t.status = ?');
      params.push(statusParam);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT t.id, t.owner_user_id AS ownerUserId,
                u.username AS ownerUsername, u.display_name AS ownerDisplayName,
                t.title, t.status, t.status_message AS statusMessage,
                t.message_count AS messageCount, t.last_actor_role AS lastActorRole,
                t.closed_at AS closedAt, cb.display_name AS closedByDisplayName,
                t.deleted_at AS deletedAt, db_u.display_name AS deletedByDisplayName,
                t.created_at AS createdAt, t.updated_at AS updatedAt,
                r.last_read_at AS lastReadAt
         FROM support_tickets t
         LEFT JOIN users u ON u.id = t.owner_user_id
         LEFT JOIN users cb ON cb.id = t.closed_by_user_id
         LEFT JOIN users db_u ON db_u.id = t.deleted_by_user_id
         LEFT JOIN ticket_reads r ON r.ticket_id = t.id AND r.user_id = ?
         ${where}
         ORDER BY t.updated_at DESC
         LIMIT 200`,
      )
      .all(...params) as TicketRow[];

    return c.json({
      items: rows.map((row) => formatTicketSummary(row, isAdmin)),
      maxOpenPerUser: ticketsMaxOpenPerUser(),
      maxMessages: MAX_MESSAGES_PER_TICKET,
    });
  });

  api.get('/tickets/:id', (c) => {
    const uid = c.get('userId');
    const actor = getUserById(uid);
    if (!actor) return apiError(c, 'Authentication required.', 401);
    const isAdmin = actor.role === 'admin';
    const id = c.req.param('id');

    const row = db
      .prepare(
        `SELECT t.id, t.owner_user_id AS ownerUserId,
                u.username AS ownerUsername, u.display_name AS ownerDisplayName,
                t.title, t.status, t.status_message AS statusMessage,
                t.message_count AS messageCount, t.last_actor_role AS lastActorRole,
                t.closed_at AS closedAt, cb.display_name AS closedByDisplayName,
                t.deleted_at AS deletedAt, db_u.display_name AS deletedByDisplayName,
                t.created_at AS createdAt, t.updated_at AS updatedAt,
                r.last_read_at AS lastReadAt
         FROM support_tickets t
         LEFT JOIN users u ON u.id = t.owner_user_id
         LEFT JOIN users cb ON cb.id = t.closed_by_user_id
         LEFT JOIN users db_u ON db_u.id = t.deleted_by_user_id
         LEFT JOIN ticket_reads r ON r.ticket_id = t.id AND r.user_id = ?
         WHERE t.id = ?`,
      )
      .get(uid, id) as TicketRow | undefined;

    if (!row || (!isAdmin && (row.ownerUserId !== uid || row.status === 'deleted'))) {
      return apiError(c, 'Ticket not found.', 404);
    }

    const now = new Date().toISOString();
    upsertRead(row.id, uid, now);

    const messages = db
      .prepare(
        `SELECT id, ticket_id AS ticketId, author_user_id AS authorUserId,
                author_role AS authorRole, author_display_name AS authorDisplayName,
                body, created_at AS createdAt
         FROM ticket_messages
         WHERE ticket_id = ?
         ORDER BY created_at ASC, rowid ASC`,
      )
      .all(row.id) as TicketMessageRow[];

    return c.json({
      ticket: { ...formatTicketSummary({ ...row, lastReadAt: now }, isAdmin), unread: false },
      messages,
    });
  });

  api.post('/tickets', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const actor = getUserById(uid);
    if (!actor) return apiError(c, 'Authentication required.', 401);

    const body = await parseBody(c);
    if (!isPlainObject(body) || typeof body.title !== 'string' || typeof body.message !== 'string') {
      return apiError(c, 'Title and message are required.');
    }
    const title = body.title.trim();
    const message = body.message.trim();
    if (title.length < 1 || title.length > MAX_TITLE_LEN) {
      return apiError(c, `Title must be between 1 and ${MAX_TITLE_LEN} characters.`);
    }
    if (message.length < 1 || message.length > MAX_MESSAGE_LEN) {
      return apiError(c, `Message must be between 1 and ${MAX_MESSAGE_LEN} characters.`);
    }

    const maxOpen = ticketsMaxOpenPerUser();
    const isAdmin = actor.role === 'admin';
    const ticketId = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    const now = new Date().toISOString();

    const result = db.transaction(() => {
      if (!isAdmin) {
        const openRow = db
          .prepare("SELECT COUNT(*) AS count FROM support_tickets WHERE owner_user_id = ? AND status IN ('open', 'answered')")
          .get(uid) as { count: number };
        if (openRow.count >= maxOpen) {
          return { error: `Open ticket limit reached (${maxOpen} max). Wait for an administrator to close an existing ticket.` } as const;
        }
      }

      db.prepare(
        `INSERT INTO support_tickets (
          id, owner_user_id, title, status, status_message, message_count,
          last_actor_role, closed_at, closed_by_user_id, deleted_at, deleted_by_user_id,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'open', NULL, 1, 'user', NULL, NULL, NULL, NULL, ?, ?)`,
      ).run(ticketId, uid, title, now, now);

      db.prepare(
        `INSERT INTO ticket_messages (id, ticket_id, author_user_id, author_role, author_display_name, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(messageId, ticketId, uid, actor.role, actor.displayName, message, now);

      upsertRead(ticketId, uid, now);
      writeAudit('ticket.created', uid, uid, { ticketId, messageCount: 1 });
      return { ok: true } as const;
    }).immediate();

    if ('error' in result) {
      return apiError(c, result.error ?? 'Open ticket limit reached.', 409);
    }

    return c.json(
      {
        ticket: {
          id: ticketId,
          ownerUserId: uid,
          ownerUsername: actor.username,
          ownerDisplayName: actor.displayName,
          title,
          status: 'open' as TicketStatus,
          statusMessage: null,
          messageCount: 1,
          maxMessages: MAX_MESSAGES_PER_TICKET,
          lastActorRole: 'user' as const,
          closedAt: null,
          closedByDisplayName: null,
          deletedAt: null,
          deletedByDisplayName: null,
          createdAt: now,
          updatedAt: now,
          unread: false,
        },
        message: {
          id: messageId,
          ticketId,
          authorUserId: uid,
          authorRole: actor.role,
          authorDisplayName: actor.displayName,
          body: message,
          createdAt: now,
        },
      },
      201,
    );
  });

  api.post('/tickets/:id/messages', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const actor = getUserById(uid);
    if (!actor) return apiError(c, 'Authentication required.', 401);
    const isAdmin = actor.role === 'admin';
    const id = c.req.param('id');

    const body = await parseBody(c);
    if (!isPlainObject(body) || typeof body.message !== 'string') {
      return apiError(c, 'Message is required.');
    }
    const message = body.message.trim();
    if (message.length < 1 || message.length > MAX_MESSAGE_LEN) {
      return apiError(c, `Message must be between 1 and ${MAX_MESSAGE_LEN} characters.`);
    }

    const messageId = crypto.randomUUID();
    const now = new Date().toISOString();

    const outcome = db.transaction(() => {
      const existing = db
        .prepare(
          `SELECT id, owner_user_id AS ownerUserId, status, message_count AS messageCount
           FROM support_tickets WHERE id = ?`,
        )
        .get(id) as { id: string; ownerUserId: string; status: TicketStatus; messageCount: number } | undefined;

      if (!existing || (!isAdmin && (existing.ownerUserId !== uid || existing.status === 'deleted'))) {
        return { ok: false as const, status: 404 as const, error: 'Ticket not found.' };
      }
      if (existing.status === 'deleted') {
        return { ok: false as const, status: 409 as const, error: 'Ticket is deleted and read-only.' };
      }
      if (CLOSED_STATUSES.has(existing.status)) {
        return { ok: false as const, status: 409 as const, error: 'Ticket is closed and cannot accept new messages.' };
      }
      if (existing.messageCount >= MAX_MESSAGES_PER_TICKET) {
        return { ok: false as const, status: 409 as const, error: `Maximum of ${MAX_MESSAGES_PER_TICKET} messages reached.` };
      }

      const nextCount = existing.messageCount + 1;
      const autoClose = nextCount >= MAX_MESSAGES_PER_TICKET;
      const nextStatus: TicketStatus = autoClose
        ? 'closed_unsolved'
        : isAdmin && existing.status === 'open'
          ? 'answered'
          : existing.status;
      const nextStatusMessage = autoClose
        ? `Automatically closed: maximum of ${MAX_MESSAGES_PER_TICKET} messages reached.`
        : null;

      db.prepare(
        `INSERT INTO ticket_messages (id, ticket_id, author_user_id, author_role, author_display_name, body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(messageId, existing.id, uid, actor.role, actor.displayName, message, now);

      if (autoClose) {
        db.prepare(
          `UPDATE support_tickets
           SET message_count = ?, status = ?, status_message = ?, last_actor_role = ?,
               closed_at = ?, closed_by_user_id = ?, updated_at = ?
           WHERE id = ?`,
        ).run(nextCount, nextStatus, nextStatusMessage, actor.role, now, uid, now, existing.id);
      } else {
        db.prepare(
          `UPDATE support_tickets
           SET message_count = ?, status = ?, last_actor_role = ?, updated_at = ?
           WHERE id = ?`,
        ).run(nextCount, nextStatus, actor.role, now, existing.id);
      }

      upsertRead(existing.id, uid, now);
      writeAudit('ticket.replied', uid, existing.ownerUserId, {
        ticketId: existing.id,
        messageCount: nextCount,
        autoClosed: autoClose,
        status: nextStatus,
      });

      return {
        ok: true as const,
        messageCount: nextCount,
        ticketStatus: nextStatus,
        statusMessage: nextStatusMessage,
        autoClosed: autoClose,
      };
    }).immediate();

    if (!outcome.ok) {
      return apiError(c, outcome.error, outcome.status);
    }

    return c.json(
      {
        message: {
          id: messageId,
          ticketId: id,
          authorUserId: uid,
          authorRole: actor.role,
          authorDisplayName: actor.displayName,
          body: message,
          createdAt: now,
        },
        messageCount: outcome.messageCount,
        status: outcome.ticketStatus,
        statusMessage: outcome.statusMessage,
        autoClosed: outcome.autoClosed,
      },
      201,
    );
  });

  api.patch('/tickets/:id', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const actor = getUserById(uid);
    if (!actor) return apiError(c, 'Authentication required.', 401);
    if (actor.role !== 'admin') return apiError(c, 'Administrator access required.', 403);
    const id = c.req.param('id');

    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      typeof body.status !== 'string' ||
      !ALLOWED_STATUS_UPDATES.has(body.status as Exclude<TicketStatus, 'deleted'>) ||
      (body.statusMessage !== undefined && body.statusMessage !== null && typeof body.statusMessage !== 'string')
    ) {
      return apiError(c, 'Invalid ticket status update payload.');
    }

    const nextStatus = body.status as Exclude<TicketStatus, 'deleted'>;
    const statusMessage =
      typeof body.statusMessage === 'string' && body.statusMessage.trim().length > 0
        ? body.statusMessage.trim()
        : null;
    if (statusMessage && statusMessage.length > MAX_STATUS_MESSAGE_LEN) {
      return apiError(c, `Status message must be at most ${MAX_STATUS_MESSAGE_LEN} characters.`);
    }

    const now = new Date().toISOString();
    const outcome = db.transaction(() => {
      const existing = db
        .prepare('SELECT id, owner_user_id AS ownerUserId, status FROM support_tickets WHERE id = ?')
        .get(id) as { id: string; ownerUserId: string; status: TicketStatus } | undefined;
      if (!existing) return { ok: false as const, status: 404 as const, error: 'Ticket not found.' };
      if (existing.status === 'deleted') {
        return { ok: false as const, status: 409 as const, error: 'Deleted tickets are blocked and cannot be modified.' };
      }

      const isClosing = CLOSED_STATUSES.has(nextStatus);
      db.prepare(
        `UPDATE support_tickets
         SET status = ?, status_message = ?, last_actor_role = 'admin',
             closed_at = ?, closed_by_user_id = ?, updated_at = ?
         WHERE id = ?`,
      ).run(nextStatus, statusMessage, isClosing ? now : null, isClosing ? uid : null, now, id);

      upsertRead(id, uid, now);
      writeAudit('ticket.status_updated', uid, existing.ownerUserId, { ticketId: id, status: nextStatus });
      return { ok: true as const };
    }).immediate();

    if (!outcome.ok) {
      return apiError(c, outcome.error, outcome.status);
    }

    return c.json({ ok: true, status: nextStatus, statusMessage, updatedAt: now });
  });

  api.delete('/tickets/:id', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const actor = getUserById(uid);
    if (!actor) return apiError(c, 'Authentication required.', 401);
    if (actor.role !== 'admin') return apiError(c, 'Administrator access required.', 403);
    const id = c.req.param('id');

    let reason = 'Deleted by administrator.';
    const rawBody = await c.req.text().catch(() => '');
    if (rawBody.trim()) {
      try {
        const parsed = JSON.parse(rawBody) as unknown;
        if (isPlainObject(parsed) && typeof parsed.statusMessage === 'string' && parsed.statusMessage.trim()) {
          reason = parsed.statusMessage.trim().slice(0, MAX_STATUS_MESSAGE_LEN);
        }
      } catch {
        return apiError(c, 'Invalid delete payload.');
      }
    }

    const now = new Date().toISOString();
    const outcome = db.transaction(() => {
      const existing = db
        .prepare('SELECT id, owner_user_id AS ownerUserId, status FROM support_tickets WHERE id = ?')
        .get(id) as { id: string; ownerUserId: string; status: TicketStatus } | undefined;
      if (!existing) return { ok: false as const, status: 404 as const, error: 'Ticket not found.' };
      if (existing.status === 'deleted') {
        return { ok: false as const, status: 409 as const, error: 'Ticket is already deleted.' };
      }

      db.prepare(
        `UPDATE support_tickets
         SET status = 'deleted', status_message = ?, deleted_at = ?, deleted_by_user_id = ?, updated_at = ?
         WHERE id = ?`,
      ).run(reason, now, uid, now, id);

      writeAudit('ticket.deleted', uid, existing.ownerUserId, { ticketId: id, softDelete: true });
      return { ok: true as const };
    }).immediate();

    if (!outcome.ok) {
      return apiError(c, outcome.error, outcome.status);
    }

    return c.json({ ok: true, status: 'deleted', deletedAt: now, statusMessage: reason });
  });
}
