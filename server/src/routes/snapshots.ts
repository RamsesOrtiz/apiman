import crypto from 'node:crypto';
import process from 'node:process';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { writeAudit } from '../auth.js';
import { db } from '../db.js';
import { isSensitiveHeader } from '../security.js';
import { apiError, isPlainObject, isValidName, parseBody } from './shared.js';

const MAX_SNAPSHOTS_PER_REQUEST = 10;
const MAX_LABEL_LEN = 120;

function truncateUtf8(input: string, maxBytes: number): { value: string; truncated: boolean } {
  const buffer = Buffer.from(input, 'utf8');
  if (buffer.byteLength <= maxBytes) return { value: input, truncated: false };
  return { value: buffer.subarray(0, maxBytes).toString('utf8'), truncated: true };
}

function redactHeaders(headers: Record<string, unknown>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, val] of Object.entries(headers)) {
    if (typeof val !== 'string') continue;
    clean[key] = isSensitiveHeader(key) ? '[REDACTED]' : val;
  }
  return clean;
}

export function registerSnapshotRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  api.get('/requests/:id/snapshots', (c) => {
    const uid = c.get('userId');
    const requestId = c.req.param('id');
    const owned = db
      .prepare('SELECT r.id FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?')
      .get(requestId, uid);
    if (!owned) return apiError(c, 'Saved request not found.', 404);

    const rows = db
      .prepare(
        `SELECT id, request_id AS requestId, label, status_code AS statusCode,
                headers_json AS headersJson, body, body_truncated AS bodyTruncated,
                created_at AS createdAt
         FROM response_snapshots
         WHERE request_id = ? AND owner_user_id = ?
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(requestId, uid) as Array<{
      id: string;
      requestId: string;
      label: string;
      statusCode: number;
      headersJson: string;
      body: string;
      bodyTruncated: number;
      createdAt: string;
    }>;

    const items = rows.map((row) => {
      let headers: Record<string, string> = {};
      try {
        const parsed: unknown = JSON.parse(row.headersJson);
        if (isPlainObject(parsed)) headers = parsed as Record<string, string>;
      } catch {
        /* ignore malformed stored JSON */
      }
      return {
        id: row.id,
        requestId: row.requestId,
        label: row.label,
        statusCode: row.statusCode,
        headers,
        body: row.body,
        bodyTruncated: row.bodyTruncated === 1,
        createdAt: row.createdAt,
      };
    });

    return c.json({ items, maxSnapshots: MAX_SNAPSHOTS_PER_REQUEST });
  });

  api.post('/requests/:id/snapshots', bodyLimit({ maxSize: 1024 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const requestId = c.req.param('id');
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      !isValidName(body.label, MAX_LABEL_LEN) ||
      typeof body.statusCode !== 'number' ||
      !Number.isInteger(body.statusCode) ||
      body.statusCode < 100 ||
      body.statusCode > 599 ||
      typeof body.body !== 'string' ||
      (body.headers !== undefined && !isPlainObject(body.headers))
    ) {
      return apiError(c, 'Invalid snapshot payload.');
    }

    const label = body.label.trim();
    const safeHeaders = body.headers ? redactHeaders(body.headers) : {};
    const maxBodyBytes = Math.max(1024, Number(process.env.APIMAN_HISTORY_MAX_BODY_BYTES) || 1_048_576);
    const { value: savedBody, truncated } = truncateUtf8(body.body, maxBodyBytes);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    const outcome = db.transaction(() => {
      const owned = db
        .prepare('SELECT r.id FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?')
        .get(requestId, uid);
      if (!owned) return { ok: false as const, status: 404 as const, error: 'Saved request not found.' };

      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM response_snapshots WHERE request_id = ? AND owner_user_id = ?')
        .get(requestId, uid) as { count: number };
      if (countRow.count >= MAX_SNAPSHOTS_PER_REQUEST) {
        return {
          ok: false as const,
          status: 409 as const,
          error: `Snapshot limit reached (${MAX_SNAPSHOTS_PER_REQUEST} max per request). Delete an old snapshot first.`,
        };
      }

      db.prepare(
        `INSERT INTO response_snapshots (id, request_id, owner_user_id, label, status_code, headers_json, body, body_truncated, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, requestId, uid, label, body.statusCode, JSON.stringify(safeHeaders), savedBody, truncated ? 1 : 0, now);

      writeAudit('snapshot.created', uid, uid, { snapshotId: id, requestId, statusCode: body.statusCode, truncated });
      return { ok: true as const };
    }).immediate();

    if (!outcome.ok) {
      return apiError(c, outcome.error, outcome.status);
    }

    return c.json(
      {
        id,
        requestId,
        label,
        statusCode: body.statusCode,
        headers: safeHeaders,
        body: savedBody,
        bodyTruncated: truncated,
        createdAt: now,
      },
      201,
    );
  });

  api.delete('/snapshots/:id', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const existing = db
      .prepare('SELECT id, request_id AS requestId FROM response_snapshots WHERE id = ? AND owner_user_id = ?')
      .get(id, uid) as { id: string; requestId: string } | undefined;
    if (!existing) return apiError(c, 'Snapshot not found.', 404);

    db.prepare('DELETE FROM response_snapshots WHERE id = ? AND owner_user_id = ?').run(id, uid);
    writeAudit('snapshot.deleted', uid, uid, { snapshotId: id, requestId: existing.requestId });
    return c.json({ ok: true });
  });
}
