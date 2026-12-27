import crypto from 'node:crypto';
import process from 'node:process';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  ASSERTION_OPERATORS,
  ASSERTION_TARGETS,
  MAX_ASSERTIONS_PER_REQUEST,
  loadAssertionsForRequest,
  type AssertionOperator,
  type AssertionTarget,
} from '../assertions.js';
import { writeAudit } from '../auth.js';
import { decryptAuthConfig, encryptAuthConfig, redactAuthConfig, validateAuthConfig } from '../auth-config.js';
import { db } from '../db.js';
import { isSensitiveHeader } from '../security.js';
import { ALLOWED_METHODS } from '../types.js';
import { apiError, existsOwnedWorkspace, isPlainObject, isValidName, jsonHeaders, parseBody, type KV } from './shared.js';

const MAX_IMPORT_COLLECTIONS = 100;
const MAX_IMPORT_REQUESTS = 500;
const MAX_COLLECTION_EXPORT_BYTES = 10 * 1024 * 1024;

function duplicateName(original: string, maxLen: number): string {
  const suffix = ' (copy)';
  const trimmed = original.trim();
  if (trimmed.length + suffix.length <= maxLen) return `${trimmed}${suffix}`;
  return `${trimmed.slice(0, maxLen - suffix.length).trimEnd()}${suffix}`;
}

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

  api.post('/requests/:id/duplicate', (c) => {
    const uid = c.get('userId');
    const current = db
      .prepare('SELECT r.* FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?')
      .get(c.req.param('id'), uid) as
      | {
          id: string;
          workspace_id: string;
          collection_id: string | null;
          name: string;
          method: string;
          url: string;
          headers_json: string;
          body: string;
          allow_private_network: number;
          auth_encrypted: string | null;
        }
      | undefined;
    if (!current) return apiError(c, 'Request not found.', 404);

    const maxOrderRow = current.collection_id === null
      ? (db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM saved_requests WHERE workspace_id=? AND collection_id IS NULL').get(current.workspace_id) as { maxOrder: number })
      : (db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM saved_requests WHERE workspace_id=? AND collection_id=?').get(current.workspace_id, current.collection_id) as { maxOrder: number });
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const name = duplicateName(current.name, 160);
    db.prepare(
      'INSERT INTO saved_requests(id, workspace_id, collection_id, name, method, url, headers_json, body, allow_private_network, auth_encrypted, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      id,
      current.workspace_id,
      current.collection_id,
      name,
      current.method,
      current.url,
      current.headers_json,
      current.body,
      current.allow_private_network,
      current.auth_encrypted,
      maxOrderRow.maxOrder + 1,
      now,
      now,
    );
    return c.json({ id, name }, 201);
  });

  api.get('/workspaces/:id/export', (c) => {
    const uid = c.get('userId');
    const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, uid)) return apiError(c, 'Workspace not found.', 404);
    const collectionId = c.req.query('collectionId')?.trim() || null;
    if (collectionId && !db.prepare('SELECT 1 FROM collections WHERE id=? AND workspace_id=?').get(collectionId, wid)) {
      return apiError(c, 'Collection not found.', 404);
    }
    const redact = c.req.query('redact') !== 'false';
    const maxBytesRaw = Number(process.env.APIMAN_COLLECTION_EXPORT_MAX_BYTES);
    const maxBytes = Number.isFinite(maxBytesRaw) && maxBytesRaw > 0 ? Math.floor(maxBytesRaw) : MAX_COLLECTION_EXPORT_BYTES;

    const collections = (
      collectionId
        ? db.prepare('SELECT id, name, sort_order AS sortOrder FROM collections WHERE workspace_id=? AND id=? ORDER BY sort_order, name').all(wid, collectionId)
        : db.prepare('SELECT id, name, sort_order AS sortOrder FROM collections WHERE workspace_id=? ORDER BY sort_order, name').all(wid)
    ) as Array<{ id: string; name: string; sortOrder: number }>;

    const requests = (
      collectionId
        ? db
            .prepare(
              'SELECT id, collection_id AS collectionId, name, method, url, headers_json AS headersJson, body, allow_private_network AS allowPrivateNetwork, auth_encrypted AS authEncrypted, sort_order AS sortOrder FROM saved_requests WHERE workspace_id=? AND collection_id=? ORDER BY sort_order, name',
            )
            .all(wid, collectionId)
        : db
            .prepare(
              'SELECT id, collection_id AS collectionId, name, method, url, headers_json AS headersJson, body, allow_private_network AS allowPrivateNetwork, auth_encrypted AS authEncrypted, sort_order AS sortOrder FROM saved_requests WHERE workspace_id=? ORDER BY sort_order, name',
            )
            .all(wid)
    ) as Array<{
      id: string;
      collectionId: string | null;
      name: string;
      method: string;
      url: string;
      headersJson: string;
      body: string;
      allowPrivateNetwork: number;
      authEncrypted: string | null;
      sortOrder: number;
    }>;

    const colNameById = new Map(collections.map((col) => [col.id, col.name]));
    const exportedRequests: Array<Record<string, unknown>> = [];
    let runningBytes = 256;
    for (const row of requests) {
      let headers: KV[] = [];
      try {
        const parsed: unknown = JSON.parse(row.headersJson);
        if (Array.isArray(parsed)) headers = parsed as KV[];
      } catch {
        headers = [];
      }
      const decoded = decryptAuthConfig(row.authEncrypted);
      const customApiKeyHeader = decoded.auth.type === 'api-key' ? decoded.auth.headerName.toLowerCase() : null;
      const safeHeaders = redact
        ? headers.map((header) =>
            isSensitiveHeader(header.key) || (customApiKeyHeader && header.key.toLowerCase() === customApiKeyHeader)
              ? { ...header, value: '[REDACTED]' }
              : header,
          )
        : headers;
      const entry = {
        name: row.name,
        collectionName: row.collectionId ? (colNameById.get(row.collectionId) ?? null) : null,
        method: row.method,
        url: row.url,
        headers: safeHeaders,
        body: row.body,
        allowPrivateNetwork: row.allowPrivateNetwork === 1,
        auth: redact ? redactAuthConfig(decoded.auth) : decoded.auth,
        sortOrder: row.sortOrder,
      };
      runningBytes += Buffer.byteLength(JSON.stringify(entry), 'utf8') + 2;
      if (runningBytes > maxBytes) {
        return apiError(c, 'Collection export exceeds the maximum allowed size.', 413);
      }
      exportedRequests.push(entry);
    }

    const payload = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      redacted: redact,
      collections: collections.map((col) => ({ name: col.name, sortOrder: col.sortOrder })),
      requests: exportedRequests,
    };

    writeAudit('collection.exported', uid, uid, {
      workspaceId: wid,
      collectionId,
      collectionCount: collections.length,
      requestCount: exportedRequests.length,
      redacted: redact,
    });

    c.header('Cache-Control', 'no-store');
    c.header('Content-Disposition', 'attachment; filename="apiman-collections.json"');
    return c.json(payload);
  });

  api.post('/workspaces/:id/import', bodyLimit({ maxSize: 10 * 1024 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const wid = c.req.param('id');
    if (!existsOwnedWorkspace(wid, uid)) return apiError(c, 'Workspace not found.', 404);
    const body = await parseBody(c);
    if (!isPlainObject(body) || !Array.isArray(body.requests)) {
      return apiError(c, 'Invalid import payload: "requests" array is required.');
    }
    const rawCollections = body.collections === undefined ? [] : body.collections;
    if (!Array.isArray(rawCollections) || rawCollections.length > MAX_IMPORT_COLLECTIONS) {
      return apiError(c, `Collections must be an array of at most ${MAX_IMPORT_COLLECTIONS} items.`);
    }
    if (body.requests.length > MAX_IMPORT_REQUESTS) {
      return apiError(c, `Requests must contain at most ${MAX_IMPORT_REQUESTS} items.`);
    }

    const validCollections: Array<{ name: string; sortOrder: number }> = [];
    for (const item of rawCollections) {
      if (!isPlainObject(item) || !isValidName(item.name, 120)) {
        return apiError(c, 'Invalid collection entry in import payload.');
      }
      const sortOrder = typeof item.sortOrder === 'number' && Number.isInteger(item.sortOrder) ? item.sortOrder : validCollections.length;
      validCollections.push({ name: item.name.trim(), sortOrder });
    }

    const validRequests: Array<{
      name: string;
      collectionName: string | null;
      method: string;
      url: string;
      headersJson: string;
      body: string;
      allowPrivateNetwork: number;
      authEncrypted: string | null;
      sortOrder: number;
    }> = [];
    for (let index = 0; index < body.requests.length; index += 1) {
      const item = body.requests[index];
      if (
        !isPlainObject(item) ||
        !isValidName(item.name, 160) ||
        !ALLOWED_METHODS.includes(item.method as never) ||
        typeof item.url !== 'string' ||
        Buffer.byteLength(item.url, 'utf8') > 8192 ||
        typeof item.body !== 'string' ||
        Buffer.byteLength(item.body, 'utf8') > 2 * 1024 * 1024 ||
        (item.allowPrivateNetwork !== undefined && typeof item.allowPrivateNetwork !== 'boolean') ||
        (item.collectionName !== undefined && item.collectionName !== null && !isValidName(item.collectionName, 120))
      ) {
        return apiError(c, `Invalid request entry at index ${index}.`);
      }
      const headersJson = jsonHeaders(item.headers ?? []);
      if (!headersJson) return apiError(c, `Invalid headers for request at index ${index}.`);
      const authCheck = validateAuthConfig(item.auth);
      if (!authCheck.ok) return apiError(c, `Invalid auth for request at index ${index}.`);
      let authEncrypted: string | null;
      try {
        authEncrypted = encryptAuthConfig(authCheck.auth);
      } catch {
        return apiError(c, 'Encryption is not configured on the server.', 400);
      }
      validRequests.push({
        name: item.name.trim(),
        collectionName: typeof item.collectionName === 'string' ? item.collectionName.trim() : null,
        method: item.method as string,
        url: item.url,
        headersJson,
        body: item.body,
        allowPrivateNetwork: item.allowPrivateNetwork === true ? 1 : 0,
        authEncrypted,
        sortOrder: typeof item.sortOrder === 'number' && Number.isInteger(item.sortOrder) ? item.sortOrder : index,
      });
    }

    const now = new Date().toISOString();
    let createdCollections = 0;
    db.transaction(() => {
      const existingCols = db.prepare('SELECT id, name FROM collections WHERE workspace_id=?').all(wid) as Array<{ id: string; name: string }>;
      const colIdByName = new Map<string, string>();
      for (const col of existingCols) {
        colIdByName.set(col.name.toLowerCase(), col.id);
      }
      const insertCol = db.prepare('INSERT INTO collections(id, workspace_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
      for (const col of validCollections) {
        const key = col.name.toLowerCase();
        if (!colIdByName.has(key)) {
          const cid = crypto.randomUUID();
          insertCol.run(cid, wid, col.name, col.sortOrder, now, now);
          colIdByName.set(key, cid);
          createdCollections += 1;
        }
      }
      const insertReq = db.prepare(
        'INSERT INTO saved_requests(id, workspace_id, collection_id, name, method, url, headers_json, body, allow_private_network, auth_encrypted, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      );
      for (const req of validRequests) {
        let collectionId: string | null = null;
        if (req.collectionName) {
          const key = req.collectionName.toLowerCase();
          collectionId = colIdByName.get(key) ?? null;
          if (!collectionId) {
            collectionId = crypto.randomUUID();
            insertCol.run(collectionId, wid, req.collectionName, colIdByName.size, now, now);
            colIdByName.set(key, collectionId);
            createdCollections += 1;
          }
        }
        insertReq.run(
          crypto.randomUUID(),
          wid,
          collectionId,
          req.name,
          req.method,
          req.url,
          req.headersJson,
          req.body,
          req.allowPrivateNetwork,
          req.authEncrypted,
          req.sortOrder,
          now,
          now,
        );
      }
      writeAudit('collection.imported', uid, uid, {
        workspaceId: wid,
        collectionCount: createdCollections,
        requestCount: validRequests.length,
      });
    }).immediate();

    return c.json({ ok: true, collectionsCreated: createdCollections, requestsImported: validRequests.length }, 201);
  });

  api.get('/requests/:id/assertions', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const owned = db
      .prepare('SELECT r.id FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?')
      .get(id, uid);
    if (!owned) return apiError(c, 'Saved request not found.', 404);
    return c.json({ items: loadAssertionsForRequest(id), maxAssertions: MAX_ASSERTIONS_PER_REQUEST });
  });

  api.put('/requests/:id/assertions', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const owned = db
      .prepare('SELECT r.id FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?')
      .get(id, uid);
    if (!owned) return apiError(c, 'Saved request not found.', 404);

    const body = await parseBody(c);
    if (!isPlainObject(body) || !Array.isArray(body.assertions)) {
      return apiError(c, 'assertions must be an array.');
    }
    if (body.assertions.length > MAX_ASSERTIONS_PER_REQUEST) {
      return apiError(c, `Maximum of ${MAX_ASSERTIONS_PER_REQUEST} assertions per request.`);
    }

    const sanitized: Array<{
      id: string;
      target: AssertionTarget;
      property: string | null;
      operator: AssertionOperator;
      expected: string | null;
      enabled: number;
      sortOrder: number;
    }> = [];

    for (let i = 0; i < body.assertions.length; i += 1) {
      const raw = body.assertions[i];
      if (!isPlainObject(raw)) return apiError(c, 'Each assertion must be an object.');
      if (typeof raw.target !== 'string' || !ASSERTION_TARGETS.has(raw.target as AssertionTarget)) {
        return apiError(c, 'Invalid assertion target.');
      }
      if (typeof raw.operator !== 'string' || !ASSERTION_OPERATORS.has(raw.operator as AssertionOperator)) {
        return apiError(c, 'Invalid assertion operator.');
      }
      const target = raw.target as AssertionTarget;
      const operator = raw.operator as AssertionOperator;
      const property = typeof raw.property === 'string' && raw.property.trim() ? raw.property.trim() : null;
      const expected = typeof raw.expected === 'string' ? raw.expected : raw.expected === null || raw.expected === undefined ? null : String(raw.expected);
      const enabled = raw.enabled === false ? 0 : 1;

      if ((target === 'header' || target === 'jsonPath') && !property) {
        return apiError(c, `Assertion property is required for target "${target}".`);
      }
      if (property && property.length > 200) {
        return apiError(c, 'Assertion property must be at most 200 characters.');
      }
      if (expected && expected.length > 1000) {
        return apiError(c, 'Assertion expected value must be at most 1000 characters.');
      }
      sanitized.push({
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : crypto.randomUUID(),
        target,
        property,
        operator,
        expected,
        enabled,
        sortOrder: i,
      });
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      db.prepare('DELETE FROM request_assertions WHERE request_id = ?').run(id);
      const insert = db.prepare(
        `INSERT INTO request_assertions (id, request_id, target, property, operator, expected, enabled, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const row of sanitized) {
        insert.run(row.id, id, row.target, row.property, row.operator, row.expected, row.enabled, row.sortOrder, now);
      }
    }).immediate();

    return c.json({ items: loadAssertionsForRequest(id), maxAssertions: MAX_ASSERTIONS_PER_REQUEST });
  });
}
