import crypto from 'node:crypto';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { db } from './db.js';
import { createWorkspace, getUserById, verifyBearerHeader, writeAudit } from './auth.js';
import { hashPassword } from './passwords.js';
import { ALLOWED_METHODS } from './types.js';

const origins = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
interface UserRow { id: string; role: 'admin' | 'user'; isActive: number }
interface KV { key: string; value: string; enabled: boolean }
type ApiContext = Context<{ Variables: { userId: string } }>;
function hashSession(raw: string): string { return crypto.createHash('sha256').update(raw).digest('hex'); }
function sessionCookie(c: ApiContext): string | undefined {
  const cookie = c.req.header('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith('apiman_session='));
  const raw = cookie?.slice('apiman_session='.length);
  if (!raw || c.req.header('x-apiman-client') !== 'local-ui') return undefined;
  const row = db.prepare(`SELECT u.id, u.role, u.is_active AS isActive FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.expires_at>?`).get(hashSession(raw), Date.now()) as UserRow | undefined;
  return row?.isActive === 1 ? row.id : undefined;
}
function userId(c: ApiContext): string | undefined {
  const authorization = c.req.header('authorization');
  if (authorization) {
    try { return verifyBearerHeader(authorization).user.id; } catch { return undefined; }
  }
  return sessionCookie(c);
}
async function parseBody(c: { req: { json: <T>() => Promise<T> } }): Promise<unknown> {
  try { return await c.req.json<unknown>(); } catch { return null; }
}
function object(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function name(value: unknown, max: number): value is string { return typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= max; }
function validHeaders(value: unknown): value is KV[] {
  return Array.isArray(value) && value.length <= 100 && value.every((row) => object(row) && typeof row.key === 'string' && typeof row.value === 'string' && typeof row.enabled === 'boolean' && row.key.length <= 1024 && row.value.length <= 8192 && !/[\r\n]/.test(row.key + row.value));
}
function jsonHeaders(headers: unknown): string | undefined {
  return validHeaders(headers) ? JSON.stringify(headers.map(({ key, value, enabled }) => ({ key, value, enabled }))) : undefined;
}
function error(c: ApiContext, message: string, status: 400 | 401 | 403 | 404 | 409 | 413 = 400) { c.header('Cache-Control', 'no-store'); return c.json({ error: message }, status); }
function existsOwnedWorkspace(id: string, user: string): boolean { return !!db.prepare('SELECT 1 FROM workspaces WHERE id=? AND owner_user_id=?').get(id, user); }
function historyLimit(): number {
  const parsed = Number(process.env.APIMAN_HISTORY_LIMIT);
  const value = Math.floor(Number.isFinite(parsed) ? parsed : 100);
  return Math.min(1000, Math.max(10, value));
}

export function createDataApi(): Hono<{ Variables: { userId: string } }> {
  const api = new Hono<{ Variables: { userId: string } }>();
  api.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    const mutating = ['POST', 'PATCH', 'DELETE'].includes(c.req.method);
    const cookieAuth = !c.req.header('authorization');
    if (cookieAuth && (c.req.header('x-apiman-client') !== 'local-ui' || (mutating && !origins.has(c.req.header('origin') ?? '')))) return error(c, 'Local UI origin check failed.', 403);
    const id = userId(c);
    if (!id) return error(c, 'Authentication required.', 401);
    c.set('userId', id);
    await next();
  });

  api.use('/admin/*', async (c, next) => {
    const current = getUserById(c.get('userId'));
    if (current?.role !== 'admin') return error(c, 'Administrator access required.', 403);
    await next();
  });
  api.get('/admin/users', (c) => c.json(db.prepare('SELECT id, username, display_name AS displayName, role, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM users ORDER BY username COLLATE NOCASE').all()));
  api.post('/admin/users', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const body = await parseBody(c);
    if (!object(body) || !name(body.username, 64) || !/^[A-Za-z0-9._-]+$/.test((body.username as string).trim()) || !name(body.displayName, 80) || typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 256 || typeof body.role !== 'string' || !['admin', 'user'].includes(body.role)) return error(c, 'Invalid user. Check the username, display name, password length, and role.');
    const username = (body.username as string).trim(); const displayName = (body.displayName as string).trim();
    if (db.prepare('SELECT 1 FROM users WHERE username=? COLLATE NOCASE').get(username)) return error(c, 'Username already exists.', 409);
    const id = crypto.randomUUID(); const now = new Date().toISOString(); const passwordHash = await hashPassword(body.password);
    try {
      db.transaction(() => {
        db.prepare('INSERT INTO users(id, username, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, username, displayName, passwordHash, body.role, now, now);
        createWorkspace(id); writeAudit('user.created', c.get('userId'), id, { role: body.role });
      }).immediate();
    } catch { return error(c, 'Could not create user.', 409); }
    return c.json({ id, username, displayName, role: body.role, isActive: 1, createdAt: now, updatedAt: now }, 201);
  });
  api.patch('/admin/users/:id', async (c) => {
    const targetId = c.req.param('id'); const actorId = c.get('userId');
    const target = getUserById(targetId); if (!target) return error(c, 'User not found.', 404);
    const body = await parseBody(c);
    if (!object(body) || (body.displayName !== undefined && !name(body.displayName, 80)) || (body.role !== undefined && (typeof body.role !== 'string' || !['admin', 'user'].includes(body.role))) || (body.isActive !== undefined && typeof body.isActive !== 'boolean')) return error(c, 'Invalid user update.');
    const nextRole = (body.role as 'admin' | 'user' | undefined) ?? target.role;
    const nextActive = (body.isActive as boolean | undefined) ?? (target.isActive === 1);
    if (actorId === targetId && (nextRole !== 'admin' || !nextActive)) return error(c, 'You cannot demote or disable your own account.', 409);
    try {
      db.transaction(() => {
        if (target.role === 'admin' && target.isActive === 1 && (nextRole !== 'admin' || !nextActive)) {
          const activeAdmins = (db.prepare("SELECT count(*) AS count FROM users WHERE role='admin' AND is_active=1").get() as { count: number }).count;
          if (activeAdmins <= 1) throw new Error('last-admin');
        }
        const changedAuth = nextRole !== target.role || nextActive !== (target.isActive === 1);
        db.prepare('UPDATE users SET display_name=COALESCE(?, display_name), role=?, is_active=?, auth_version=auth_version+?, updated_at=? WHERE id=?').run(body.displayName === undefined ? null : (body.displayName as string).trim(), nextRole, nextActive ? 1 : 0, changedAuth ? 1 : 0, new Date().toISOString(), targetId);
        if (changedAuth) db.prepare('DELETE FROM sessions WHERE user_id=?').run(targetId);
        writeAudit('user.updated', actorId, targetId, { role: nextRole, isActive: nextActive });
      }).immediate();
    } catch (cause) { if (cause instanceof Error && cause.message === 'last-admin') return error(c, 'The last active administrator cannot be demoted or disabled.', 409); return error(c, 'Could not update user.'); }
    return c.json({ ok: true });
  });
  api.post('/admin/users/:id/password', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const targetId = c.req.param('id'); if (!getUserById(targetId)) return error(c, 'User not found.', 404);
    const body = await parseBody(c); if (!object(body) || typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 256) return error(c, 'Password must be 8–256 characters.');
    const passwordHash = await hashPassword(body.password);
    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash=?, auth_version=auth_version+1, updated_at=? WHERE id=?').run(passwordHash, new Date().toISOString(), targetId);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(targetId);
      writeAudit('user.password_reset', c.get('userId'), targetId);
    }).immediate();
    return c.json({ ok: true });
  });
  api.delete('/admin/users/:id', (c) => {
    const targetId = c.req.param('id'); const target = getUserById(targetId); if (!target) return error(c, 'User not found.', 404);
    const actorId = c.get('userId'); if (actorId === targetId) return error(c, 'You cannot delete your own account.', 409);
    try {
      db.transaction(() => {
        if (target.role === 'admin' && target.isActive === 1) {
          const count = (db.prepare("SELECT count(*) AS count FROM users WHERE role='admin' AND is_active=1").get() as { count: number }).count;
          if (count <= 1) throw new Error('last-admin');
        }
        writeAudit('user.deleted', actorId, targetId);
        db.prepare('DELETE FROM users WHERE id=?').run(targetId);
      }).immediate();
    } catch (cause) { if (cause instanceof Error && cause.message === 'last-admin') return error(c, 'The last active administrator cannot be deleted.', 409); return error(c, 'Could not delete user.'); }
    return c.json({ ok: true });
  });

  api.get('/workspaces', (c) => {
    const id = c.get('userId') as string;
    let rows = db.prepare('SELECT id, name, is_default AS isDefault FROM workspaces WHERE owner_user_id=? ORDER BY is_default DESC, created_at').all(id);
    if (!rows.length) {
      const wid = crypto.randomUUID(); const now = new Date().toISOString();
      db.prepare("INSERT INTO workspaces(id, owner_user_id, name, is_default, created_at, updated_at) VALUES (?, ?, 'Personal', 1, ?, ?)").run(wid, id, now, now);
      rows = db.prepare('SELECT id, name, is_default AS isDefault FROM workspaces WHERE owner_user_id=?').all(id);
    }
    return c.json(rows);
  });
  api.get('/workspaces/:id/tree', (c) => {
    const id = c.get('userId') as string; const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, id)) return error(c, 'Workspace not found.', 404);
    const collections = db.prepare('SELECT id, name, sort_order AS sortOrder FROM collections WHERE workspace_id=? ORDER BY sort_order, name').all(wid);
    const requests = db.prepare('SELECT id, name, method, url, collection_id AS collectionId, sort_order AS sortOrder FROM saved_requests WHERE workspace_id=? ORDER BY sort_order, name').all(wid);
    return c.json({ collections, requests });
  });
  api.post('/workspaces/:id/collections', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId') as string; const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, uid)) return error(c, 'Workspace not found.', 404);
    const body = await parseBody(c); if (!object(body) || !name(body.name, 120)) return error(c, 'Collection name must be 1–120 characters.');
    const id = crypto.randomUUID(); const now = new Date().toISOString();
    db.prepare('INSERT INTO collections(id, workspace_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, wid, body.name.trim(), now, now);
    return c.json({ id, name: body.name.trim() }, 201);
  });
  api.patch('/collections/:id', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId') as string; const row = db.prepare('SELECT c.id FROM collections c JOIN workspaces w ON w.id=c.workspace_id WHERE c.id=? AND w.owner_user_id=?').get(c.req.param('id'), uid);
    if (!row) return error(c, 'Collection not found.', 404);
    const body = await parseBody(c); if (!object(body) || (body.name !== undefined && !name(body.name, 120)) || (body.sortOrder !== undefined && !Number.isInteger(body.sortOrder))) return error(c, 'Invalid collection update.');
    if (body.name !== undefined) db.prepare('UPDATE collections SET name=?, updated_at=? WHERE id=?').run((body.name as string).trim(), new Date().toISOString(), c.req.param('id'));
    if (body.sortOrder !== undefined) db.prepare('UPDATE collections SET sort_order=? WHERE id=?').run(body.sortOrder, c.req.param('id'));
    return c.json({ ok: true });
  });
  api.delete('/collections/:id', (c) => {
    const uid = c.get('userId') as string; const result = db.prepare('DELETE FROM collections WHERE id IN (SELECT c.id FROM collections c JOIN workspaces w ON w.id=c.workspace_id WHERE c.id=? AND w.owner_user_id=?)').run(c.req.param('id'), uid);
    return result.changes ? c.json({ ok: true }) : error(c, 'Collection not found.', 404);
  });
  api.get('/requests/:id', (c) => {
    const row = db.prepare(`SELECT r.id, r.name, r.method, r.url, r.headers_json AS headersJson, r.body,
      r.allow_private_network AS allowPrivateNetwork, r.collection_id AS collectionId
      FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?`).get(c.req.param('id'), c.get('userId')) as (Record<string, unknown> & { headersJson: string }) | undefined;
    if (!row) return error(c, 'Request not found.', 404);
    const { headersJson, ...rest } = row; return c.json({ ...rest, headers: JSON.parse(headersJson) as KV[] });
  });
  api.post('/workspaces/:id/requests', bodyLimit({ maxSize: 2 * 1024 * 1024 + 64 * 1024 }), async (c) => {
    const uid = c.get('userId') as string; const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, uid)) return error(c, 'Workspace not found.', 404);
    const body = await parseBody(c);
    if (!object(body) || !name(body.name, 160) || !ALLOWED_METHODS.includes(body.method as never) || typeof body.url !== 'string' || Buffer.byteLength(body.url, 'utf8') > 8192 || typeof body.body !== 'string' || Buffer.byteLength(body.body) > 2 * 1024 * 1024 || typeof body.allowPrivateNetwork !== 'boolean') return error(c, 'Invalid saved request.');
    const headersJson = jsonHeaders(body.headers); if (!headersJson) return error(c, 'Headers must contain at most 100 valid rows.');
    const collection = body.collectionId;
    if (collection !== undefined && collection !== null && (typeof collection !== 'string' || !db.prepare('SELECT 1 FROM collections WHERE id=? AND workspace_id=?').get(collection, wid))) return error(c, 'Collection not found.', 404);
    const id = crypto.randomUUID(); const now = new Date().toISOString();
    db.prepare('INSERT INTO saved_requests(id, workspace_id, collection_id, name, method, url, headers_json, body, allow_private_network, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, wid, collection ?? null, body.name.trim(), body.method, body.url, headersJson, body.body, body.allowPrivateNetwork ? 1 : 0, now, now);
    return c.json({ id }, 201);
  });
  api.patch('/requests/:id', bodyLimit({ maxSize: 2 * 1024 * 1024 + 64 * 1024 }), async (c) => {
    const uid = c.get('userId') as string; const current = db.prepare('SELECT r.* FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?').get(c.req.param('id'), uid) as Record<string, unknown> | undefined;
    if (!current) return error(c, 'Request not found.', 404);
    const body = await parseBody(c); if (!object(body)) return error(c, 'Invalid request update.');
    const nameValue = body.name ?? current.name; const method = body.method ?? current.method; const url = body.url ?? current.url;
    const bodyValue = body.body ?? current.body; const privateValue = body.allowPrivateNetwork ?? Boolean(current.allow_private_network); const headersJson = body.headers === undefined ? current.headers_json as string : jsonHeaders(body.headers);
    if (!name(nameValue, 160) || !ALLOWED_METHODS.includes(method as never) || typeof url !== 'string' || Buffer.byteLength(url, 'utf8') > 8192 || typeof bodyValue !== 'string' || Buffer.byteLength(bodyValue) > 2 * 1024 * 1024 || typeof privateValue !== 'boolean' || !headersJson) return error(c, 'Invalid saved request.');
    const collection = body.collectionId === undefined ? current.collection_id : body.collectionId;
    if (collection !== null && (typeof collection !== 'string' || !db.prepare('SELECT 1 FROM collections WHERE id=? AND workspace_id=?').get(collection, current.workspace_id))) return error(c, 'Collection not found.', 404);
    db.prepare('UPDATE saved_requests SET name=?, collection_id=?, method=?, url=?, headers_json=?, body=?, allow_private_network=?, updated_at=? WHERE id=?').run((nameValue as string).trim(), collection, method, url, headersJson, bodyValue, privateValue ? 1 : 0, new Date().toISOString(), c.req.param('id'));
    return c.json({ ok: true });
  });
  api.delete('/requests/:id', (c) => {
    const result = db.prepare('DELETE FROM saved_requests WHERE id IN (SELECT r.id FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?)').run(c.req.param('id'), c.get('userId'));
    return result.changes ? c.json({ ok: true }) : error(c, 'Request not found.', 404);
  });

  api.get('/history', (c) => {
    const uid = c.get('userId') as string; const requested = Number(c.req.query('limit') ?? historyLimit()); const limit = Number.isFinite(requested) ? Math.max(1, Math.min(historyLimit(), Math.floor(requested))) : historyLimit();
    const rows = db.prepare('SELECT id, method, url, response_status AS responseStatus, response_time_ms AS responseTimeMs, created_at AS createdAt FROM request_history WHERE user_id=? ORDER BY created_at DESC LIMIT ?').all(uid, limit);
    return c.json(rows);
  });
  api.get('/history/:id', (c) => {
    const row = db.prepare(`SELECT id, method, url, headers_json AS headersJson, body, allow_private_network AS allowPrivateNetwork,
      response_status AS responseStatus, response_status_text AS responseStatusText, response_time_ms AS responseTimeMs,
      response_size_bytes AS responseSizeBytes, response_headers_json AS responseHeadersJson, response_body AS responseBody,
      response_body_truncated AS responseBodyTruncated, created_at AS createdAt FROM request_history WHERE id=? AND user_id=?`).get(c.req.param('id'), c.get('userId')) as (Record<string, unknown> & { headersJson: string; responseHeadersJson: string }) | undefined;
    if (!row) return error(c, 'History entry not found.', 404);
    const { headersJson, responseHeadersJson, ...rest } = row;
    return c.json({ ...rest, headers: JSON.parse(headersJson), response: { status: row.responseStatus, statusText: row.responseStatusText, timeMs: row.responseTimeMs, sizeBytes: row.responseSizeBytes, headers: JSON.parse(responseHeadersJson), body: row.responseBody } });
  });
  api.delete('/history', (c) => { db.prepare('DELETE FROM request_history WHERE user_id=?').run(c.get('userId')); return c.json({ ok: true }); });
  api.delete('/history/:id', (c) => {
    const result = db.prepare('DELETE FROM request_history WHERE id=? AND user_id=?').run(c.req.param('id'), c.get('userId'));
    return result.changes ? c.json({ ok: true }) : error(c, 'History entry not found.', 404);
  });
  return api;
}
