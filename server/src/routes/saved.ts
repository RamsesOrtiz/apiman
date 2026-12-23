import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { decryptAuthConfig, encryptAuthConfig, validateAuthConfig } from '../auth-config.js';
import { db } from '../db.js';
import { ALLOWED_METHODS } from '../types.js';
import { apiError, existsOwnedWorkspace, isPlainObject, isValidName, jsonHeaders, parseBody, type KV } from './shared.js';

export function registerSavedRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  api.get('/workspaces', (c) => {
    const id = c.get('userId');
    let rows = db.prepare('SELECT id, name, is_default AS isDefault FROM workspaces WHERE owner_user_id=? ORDER BY is_default DESC, created_at').all(id);
    if (!rows.length) {
      const wid = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare("INSERT INTO workspaces(id, owner_user_id, name, is_default, created_at, updated_at) VALUES (?, ?, 'Personal', 1, ?, ?)").run(wid, id, now, now);
      rows = db.prepare('SELECT id, name, is_default AS isDefault FROM workspaces WHERE owner_user_id=?').all(id);
    }
    return c.json(rows);
  });

  api.get('/workspaces/:id/tree', (c) => {
    const id = c.get('userId');
    const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, id)) return apiError(c, 'Workspace not found.', 404);
    const collections = db.prepare('SELECT id, name, sort_order AS sortOrder FROM collections WHERE workspace_id=? ORDER BY sort_order, name').all(wid);
    const requests = db.prepare('SELECT id, name, method, url, collection_id AS collectionId, sort_order AS sortOrder FROM saved_requests WHERE workspace_id=? ORDER BY sort_order, name').all(wid);
    return c.json({ collections, requests });
  });

  api.post('/workspaces/:id/collections', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, uid)) return apiError(c, 'Workspace not found.', 404);
    const body = await parseBody(c);
    if (!isPlainObject(body) || !isValidName(body.name, 120)) return apiError(c, 'Collection name must be 1–120 characters.');
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO collections(id, workspace_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, wid, body.name.trim(), now, now);
    return c.json({ id, name: body.name.trim() }, 201);
  });

  api.patch('/collections/:id', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const row = db.prepare('SELECT c.id FROM collections c JOIN workspaces w ON w.id=c.workspace_id WHERE c.id=? AND w.owner_user_id=?').get(c.req.param('id'), uid);
    if (!row) return apiError(c, 'Collection not found.', 404);
    const body = await parseBody(c);
    if (!isPlainObject(body) || (body.name !== undefined && !isValidName(body.name, 120)) || (body.sortOrder !== undefined && !Number.isInteger(body.sortOrder))) {
      return apiError(c, 'Invalid collection update.');
    }
    if (body.name !== undefined) db.prepare('UPDATE collections SET name=?, updated_at=? WHERE id=?').run((body.name as string).trim(), new Date().toISOString(), c.req.param('id'));
    if (body.sortOrder !== undefined) db.prepare('UPDATE collections SET sort_order=? WHERE id=?').run(body.sortOrder, c.req.param('id'));
    return c.json({ ok: true });
  });

  api.delete('/collections/:id', (c) => {
    const uid = c.get('userId');
    const result = db.prepare('DELETE FROM collections WHERE id IN (SELECT c.id FROM collections c JOIN workspaces w ON w.id=c.workspace_id WHERE c.id=? AND w.owner_user_id=?)').run(c.req.param('id'), uid);
    return result.changes ? c.json({ ok: true }) : apiError(c, 'Collection not found.', 404);
  });

  api.post('/workspaces/:id/collections/reorder', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, uid)) return apiError(c, 'Workspace not found.', 404);
    const body = await parseBody(c);
    if (!isPlainObject(body) || !Array.isArray(body.orderedIds) || body.orderedIds.length === 0 || !body.orderedIds.every((id) => typeof id === 'string' && id.trim().length > 0)) {
      return apiError(c, 'orderedIds must be a non-empty array of IDs.');
    }
    const orderedIds = body.orderedIds as string[];
    if (new Set(orderedIds).size !== orderedIds.length) return apiError(c, 'orderedIds must not contain duplicates.');
    const ownedRows = db.prepare('SELECT id FROM collections WHERE workspace_id=?').all(wid) as Array<{ id: string }>;
    const ownedSet = new Set(ownedRows.map((row) => row.id));
    if (!orderedIds.every((id) => ownedSet.has(id))) return apiError(c, 'Collection not found.', 404);
    const now = new Date().toISOString();
    const updateOrder = db.prepare('UPDATE collections SET sort_order=?, updated_at=? WHERE id=? AND workspace_id=?');
    db.transaction(() => {
      orderedIds.forEach((id, index) => {
        updateOrder.run(index, now, id, wid);
      });
    }).immediate();
    return c.json({ ok: true });
  });

  api.post('/workspaces/:id/requests/reorder', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, uid)) return apiError(c, 'Workspace not found.', 404);
    const body = await parseBody(c);
    if (!isPlainObject(body) || (body.collectionId !== null && typeof body.collectionId !== 'string') || !Array.isArray(body.orderedIds) || !body.orderedIds.every((id) => typeof id === 'string' && id.trim().length > 0)) {
      return apiError(c, 'Invalid request reorder payload.');
    }
    const collectionId = body.collectionId as string | null;
    if (collectionId !== null && !db.prepare('SELECT 1 FROM collections WHERE id=? AND workspace_id=?').get(collectionId, wid)) {
      return apiError(c, 'Collection not found.', 404);
    }
    const orderedIds = body.orderedIds as string[];
    if (new Set(orderedIds).size !== orderedIds.length) return apiError(c, 'orderedIds must not contain duplicates.');
    const ownedRows = db.prepare('SELECT id FROM saved_requests WHERE workspace_id=?').all(wid) as Array<{ id: string }>;
    const ownedSet = new Set(ownedRows.map((row) => row.id));
    if (!orderedIds.every((id) => ownedSet.has(id))) return apiError(c, 'Request not found.', 404);
    const now = new Date().toISOString();
    const updateOrder = db.prepare('UPDATE saved_requests SET collection_id=?, sort_order=?, updated_at=? WHERE id=? AND workspace_id=?');
    db.transaction(() => {
      orderedIds.forEach((id, index) => {
        updateOrder.run(collectionId, index, now, id, wid);
      });
    }).immediate();
    return c.json({ ok: true });
  });

  api.get('/requests/:id', (c) => {
    const row = db
      .prepare(
        `SELECT r.id, r.name, r.method, r.url, r.headers_json AS headersJson, r.body,
        r.allow_private_network AS allowPrivateNetwork, r.collection_id AS collectionId, r.auth_encrypted AS authEncrypted
        FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?`,
      )
      .get(c.req.param('id'), c.get('userId')) as (Record<string, unknown> & { headersJson: string; authEncrypted: string | null }) | undefined;
    if (!row) return apiError(c, 'Request not found.', 404);
    const { headersJson, authEncrypted, ...rest } = row;
    const decodedAuth = decryptAuthConfig(authEncrypted);
    return c.json({ ...rest, headers: JSON.parse(headersJson) as KV[], ...decodedAuth });
  });

  api.post('/workspaces/:id/requests', bodyLimit({ maxSize: 2 * 1024 * 1024 + 64 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, uid)) return apiError(c, 'Workspace not found.', 404);
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      !isValidName(body.name, 160) ||
      !ALLOWED_METHODS.includes(body.method as never) ||
      typeof body.url !== 'string' ||
      Buffer.byteLength(body.url, 'utf8') > 8192 ||
      typeof body.body !== 'string' ||
      Buffer.byteLength(body.body) > 2 * 1024 * 1024 ||
      typeof body.allowPrivateNetwork !== 'boolean'
    ) {
      return apiError(c, 'Invalid saved request.');
    }
    const headersJson = jsonHeaders(body.headers);
    if (!headersJson) return apiError(c, 'Headers must contain at most 100 valid rows.');
    const authCheck = validateAuthConfig(body.auth);
    if (!authCheck.ok) return apiError(c, authCheck.reason);
    let authEncrypted: string | null;
    try {
      authEncrypted = encryptAuthConfig(authCheck.auth);
    } catch {
      return apiError(c, 'Encryption is not configured on the server.', 400);
    }
    const collection = body.collectionId;
    if (collection !== undefined && collection !== null && (typeof collection !== 'string' || !db.prepare('SELECT 1 FROM collections WHERE id=? AND workspace_id=?').get(collection, wid))) {
      return apiError(c, 'Collection not found.', 404);
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO saved_requests(id, workspace_id, collection_id, name, method, url, headers_json, body, allow_private_network, auth_encrypted, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(id, wid, collection ?? null, body.name.trim(), body.method, body.url, headersJson, body.body, body.allowPrivateNetwork ? 1 : 0, authEncrypted, now, now);
    return c.json({ id }, 201);
  });

  api.patch('/requests/:id', bodyLimit({ maxSize: 2 * 1024 * 1024 + 64 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const current = db.prepare('SELECT r.* FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?').get(c.req.param('id'), uid) as Record<string, unknown> | undefined;
    if (!current) return apiError(c, 'Request not found.', 404);
    const body = await parseBody(c);
    if (!isPlainObject(body)) return apiError(c, 'Invalid request update.');
    const nameValue = body.name ?? current.name;
    const method = body.method ?? current.method;
    const url = body.url ?? current.url;
    const bodyValue = body.body ?? current.body;
    const privateValue = body.allowPrivateNetwork ?? Boolean(current.allow_private_network);
    const headersJson = body.headers === undefined ? (current.headers_json as string) : jsonHeaders(body.headers);
    if (
      !isValidName(nameValue, 160) ||
      !ALLOWED_METHODS.includes(method as never) ||
      typeof url !== 'string' ||
      Buffer.byteLength(url, 'utf8') > 8192 ||
      typeof bodyValue !== 'string' ||
      Buffer.byteLength(bodyValue) > 2 * 1024 * 1024 ||
      typeof privateValue !== 'boolean' ||
      !headersJson ||
      (body.sortOrder !== undefined && !Number.isInteger(body.sortOrder))
    ) {
      return apiError(c, 'Invalid saved request.');
    }
    const collection = body.collectionId === undefined ? current.collection_id : body.collectionId;
    if (collection !== null && (typeof collection !== 'string' || !db.prepare('SELECT 1 FROM collections WHERE id=? AND workspace_id=?').get(collection, current.workspace_id))) {
      return apiError(c, 'Collection not found.', 404);
    }
    let authEncrypted = current.auth_encrypted as string | null;
    if (body.auth !== undefined) {
      const authCheck = validateAuthConfig(body.auth);
      if (!authCheck.ok) return apiError(c, authCheck.reason);
      try {
        authEncrypted = encryptAuthConfig(authCheck.auth);
      } catch {
        return apiError(c, 'Encryption is not configured on the server.', 400);
      }
    }
    const sortOrder = body.sortOrder === undefined ? current.sort_order : body.sortOrder;
    db.prepare(
      'UPDATE saved_requests SET name=?, collection_id=?, method=?, url=?, headers_json=?, body=?, allow_private_network=?, auth_encrypted=?, sort_order=?, updated_at=? WHERE id=?',
    ).run((nameValue as string).trim(), collection, method, url, headersJson, bodyValue, privateValue ? 1 : 0, authEncrypted, sortOrder, new Date().toISOString(), c.req.param('id'));
    return c.json({ ok: true });
  });

  api.delete('/requests/:id', (c) => {
    const result = db.prepare('DELETE FROM saved_requests WHERE id IN (SELECT r.id FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?)').run(c.req.param('id'), c.get('userId'));
    return result.changes ? c.json({ ok: true }) : apiError(c, 'Request not found.', 404);
  });
}
