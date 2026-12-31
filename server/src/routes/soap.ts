import crypto from 'node:crypto';
import process from 'node:process';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { writeAudit } from '../auth.js';
import { decryptAuthConfig, encryptAuthConfig, redactAuthConfig, validateAuthConfig } from '../auth-config.js';
import { db } from '../db.js';
import { requireFeature } from '../features.js';
import { ProxyAbortedError, ProxyUpstreamError, ProxyValidationError, executeProxyRequest } from '../proxy.js';
import { isSensitiveHeader } from '../security.js';
import { WsdlValidationError, parseWsdlDocument } from '../wsdl.js';
import { parseStoredHeaders } from './execution-shared.js';
import { apiError, historyLimit, isPlainObject, isValidName, jsonHeaders, parseBody } from './shared.js';

const MAX_SOAP_SNAPSHOTS = 10;
const MAX_SOAP_BODY_BYTES = 2 * 1024 * 1024;
const ALLOWED_SOAP_METHODS = new Set(['GET', 'POST']);

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlCdata(input: string): string {
  return `<![CDATA[${input.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]>`;
}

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

function normalizeWsdlUrl(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 2048) : null;
}

export function registerSoapRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  const guard = requireFeature('soap');
  api.use('/soap', guard);
  api.use('/soap/*', guard);

  // ---- WSDL checker ----
  api.post('/soap/wsdl', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      typeof body.url !== 'string' ||
      !body.url.trim() ||
      (body.allowPrivateNetwork !== undefined && typeof body.allowPrivateNetwork !== 'boolean')
    ) {
      return apiError(c, 'Valid WSDL URL is required.');
    }

    const wsdlUrl = body.url.trim();
    const allowPrivateNetwork = body.allowPrivateNetwork === true;

    try {
      const res = await executeProxyRequest(
        {
          method: 'GET',
          url: wsdlUrl,
          headers: { Accept: 'application/xml, text/xml, */*' },
          body: '',
          allowPrivateNetwork,
        },
        c.req.raw.signal,
      );
      if (res.status >= 400) {
        return apiError(c, `Failed to fetch WSDL (HTTP ${res.status} ${res.statusText}).`, 400);
      }
      const parsed = parseWsdlDocument(res.body, wsdlUrl.replace(/\?wsdl$/i, ''));
      let host = '';
      try {
        host = new URL(wsdlUrl).host;
      } catch {
        host = '';
      }
      writeAudit('soap.wsdl_checked', uid, uid, {
        host,
        operationCount: parsed.operations.length,
        soapVersion: parsed.soapVersion,
      });
      return c.json(parsed);
    } catch (err) {
      if (err instanceof WsdlValidationError || err instanceof ProxyAbortedError || err instanceof ProxyUpstreamError) {
        return apiError(c, err.message, 400);
      }
      if (err instanceof ProxyValidationError) {
        return apiError(c, err.message, err.statusCode);
      }
      return apiError(c, 'Could not fetch or parse WSDL document.', 400);
    }
  });

  // ---- Execute SOAP/XML request (isolated soap_history) ----
  api.post('/soap/execute', bodyLimit({ maxSize: MAX_SOAP_BODY_BYTES + 128 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      typeof body.method !== 'string' ||
      !ALLOWED_SOAP_METHODS.has(body.method.trim().toUpperCase()) ||
      typeof body.url !== 'string' ||
      !body.url.trim()
    ) {
      return apiError(c, 'Valid SOAP method (GET or POST) and URL are required.');
    }

    const method = body.method.trim().toUpperCase() as 'GET' | 'POST';
    const url = body.url.trim();
    const wsdlUrl = normalizeWsdlUrl(body.wsdlUrl) ?? null;
    const reqBody = method === 'POST' && typeof body.body === 'string' ? body.body : '';
    const allowPrivateNetwork = body.allowPrivateNetwork === true;
    const headersJson = jsonHeaders(body.headers) ?? '[]';
    const parsedHeaders = parseStoredHeaders(headersJson);
    const headerRecord: Record<string, string> = {};
    for (const h of parsedHeaders) {
      if (h.enabled && h.key.trim()) headerRecord[h.key.trim()] = h.value;
    }
    const authCheck = validateAuthConfig(body.auth);
    if (!authCheck.ok) return apiError(c, authCheck.reason);

    try {
      const result = await executeProxyRequest(
        {
          method,
          url,
          headers: headerRecord,
          auth: authCheck.auth,
          body: reqBody,
          allowPrivateNetwork,
        },
        c.req.raw.signal,
      );

      const maxBodyBytes = Math.max(0, Number(process.env.APIMAN_HISTORY_MAX_BODY_BYTES) || 1_048_576);
      const { value: savedBody, truncated } = truncateUtf8(result.body, maxBodyBytes);
      const historyId = crypto.randomUUID();
      let authEncrypted: string | null = null;
      try {
        authEncrypted = encryptAuthConfig(authCheck.auth);
      } catch {
        authEncrypted = null;
      }

      db.transaction(() => {
        db.prepare(
          `INSERT INTO soap_history (
            id, owner_user_id, method, url, wsdl_url, headers_json, auth_encrypted, body,
            allow_private_network, response_status, response_status_text, response_time_ms,
            response_size_bytes, response_headers_json, response_body, response_body_truncated, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          historyId,
          uid,
          method,
          url,
          wsdlUrl,
          headersJson,
          authEncrypted,
          reqBody,
          allowPrivateNetwork ? 1 : 0,
          result.status,
          result.statusText,
          result.timeMs,
          result.sizeBytes,
          JSON.stringify(result.headers),
          savedBody,
          truncated ? 1 : 0,
          new Date().toISOString(),
        );
        db.prepare(
          `DELETE FROM soap_history WHERE owner_user_id = ? AND id NOT IN (
            SELECT id FROM soap_history WHERE owner_user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
          )`,
        ).run(uid, uid, historyLimit());
      }).immediate();

      return c.json({ ...result, historyId, responseBodyTruncated: truncated });
    } catch (err) {
      if (err instanceof ProxyAbortedError) return apiError(c, err.message, 400);
      if (err instanceof ProxyValidationError) return apiError(c, err.message, err.statusCode);
      if (err instanceof ProxyUpstreamError) return apiError(c, err.message, 400);
      return apiError(c, 'Unexpected SOAP proxy error.', 400);
    }
  });

  // ---- SOAP collections CRUD & reorder ----
  api.get('/soap/collections', (c) => {
    const uid = c.get('userId');
    const items = db
      .prepare(
        `SELECT id, name, sort_order AS sortOrder FROM soap_collections
         WHERE owner_user_id = ? ORDER BY sort_order ASC, name COLLATE NOCASE`,
      )
      .all(uid);
    return c.json({ items });
  });

  api.post('/soap/collections', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (!isPlainObject(body) || !isValidName(body.name, 120)) {
      return apiError(c, 'Collection name must be 1–120 characters.');
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const maxRow = db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM soap_collections WHERE owner_user_id = ?')
      .get(uid) as { maxOrder: number };
    db.prepare(
      `INSERT INTO soap_collections (id, owner_user_id, name, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, uid, body.name.trim(), maxRow.maxOrder + 1, now, now);
    return c.json({ id, name: body.name.trim(), sortOrder: maxRow.maxOrder + 1 }, 201);
  });

  api.put('/soap/collections/reorder', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (!isPlainObject(body) || !Array.isArray(body.orderedIds) || !body.orderedIds.every((x) => typeof x === 'string')) {
      return apiError(c, 'orderedIds must be an array of IDs.');
    }
    const orderedIds = body.orderedIds as string[];
    const stmt = db.prepare('UPDATE soap_collections SET sort_order = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?');
    const now = new Date().toISOString();
    db.transaction(() => {
      orderedIds.forEach((id, idx) => stmt.run(idx, now, id, uid));
    }).immediate();
    return c.json({ ok: true });
  });

  api.patch('/soap/collections/:id', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const body = await parseBody(c);
    if (!isPlainObject(body) || !isValidName(body.name, 120)) {
      return apiError(c, 'Collection name must be 1–120 characters.');
    }
    const res = db
      .prepare('UPDATE soap_collections SET name = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?')
      .run(body.name.trim(), new Date().toISOString(), id, uid);
    return res.changes ? c.json({ ok: true }) : apiError(c, 'Collection not found.', 404);
  });

  api.delete('/soap/collections/:id', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const res = db.prepare('DELETE FROM soap_collections WHERE id = ? AND owner_user_id = ?').run(id, uid);
    return res.changes ? c.json({ ok: true }) : apiError(c, 'Collection not found.', 404);
  });

  // ---- Saved SOAP requests CRUD, duplicate & reorder ----
  api.get('/soap/saved', (c) => {
    const uid = c.get('userId');
    const items = db
      .prepare(
        `SELECT id, name, method, url, wsdl_url AS wsdlUrl, collection_id AS collectionId, sort_order AS sortOrder, updated_at AS updatedAt
         FROM soap_saved_requests WHERE owner_user_id = ? ORDER BY sort_order ASC, updated_at DESC, name COLLATE NOCASE`,
      )
      .all(uid);
    return c.json({ items });
  });

  api.put('/soap/saved/reorder', bodyLimit({ maxSize: 32 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      (body.collectionId !== null && typeof body.collectionId !== 'string') ||
      !Array.isArray(body.orderedIds) ||
      !body.orderedIds.every((x) => typeof x === 'string')
    ) {
      return apiError(c, 'Invalid reorder payload.');
    }
    const collectionId = body.collectionId as string | null;
    if (collectionId !== null) {
      const ownedCol = db.prepare('SELECT id FROM soap_collections WHERE id = ? AND owner_user_id = ?').get(collectionId, uid);
      if (!ownedCol) return apiError(c, 'Collection not found.', 404);
    }
    const orderedIds = body.orderedIds as string[];
    const stmt = db.prepare(
      'UPDATE soap_saved_requests SET collection_id = ?, sort_order = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?',
    );
    const now = new Date().toISOString();
    db.transaction(() => {
      orderedIds.forEach((id, idx) => stmt.run(collectionId, idx, now, id, uid));
    }).immediate();
    return c.json({ ok: true });
  });

  api.post('/soap/saved/:id/duplicate', (c) => {
    const uid = c.get('userId');
    const sourceId = c.req.param('id');
    const source = db
      .prepare(
        `SELECT name, method, url, wsdl_url AS wsdlUrl, headers_json AS headersJson, auth_encrypted AS authEncrypted,
                body, allow_private_network AS allowPrivateNetwork, collection_id AS collectionId
         FROM soap_saved_requests WHERE id = ? AND owner_user_id = ?`,
      )
      .get(sourceId, uid) as
      | {
          name: string;
          method: 'GET' | 'POST';
          url: string;
          wsdlUrl: string | null;
          headersJson: string;
          authEncrypted: string | null;
          body: string;
          allowPrivateNetwork: number;
          collectionId: string | null;
        }
      | undefined;
    if (!source) return apiError(c, 'Saved SOAP request not found.', 404);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const suffix = ' (copy)';
    const nextName =
      source.name.length + suffix.length <= 120
        ? `${source.name}${suffix}`
        : `${source.name.slice(0, 120 - suffix.length)}${suffix}`;
    const maxRow = db
      .prepare(
        `SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM soap_saved_requests
         WHERE owner_user_id = ? AND collection_id IS ?`,
      )
      .get(uid, source.collectionId) as { maxOrder: number };
    db.prepare(
      `INSERT INTO soap_saved_requests (id, owner_user_id, name, method, url, wsdl_url, headers_json, auth_encrypted, body, allow_private_network, collection_id, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, uid, nextName, source.method, source.url, source.wsdlUrl, source.headersJson, source.authEncrypted, source.body, source.allowPrivateNetwork, source.collectionId, maxRow.maxOrder + 1, now, now);
    writeAudit('soap.saved_created', uid, uid, { requestId: id, duplicatedFrom: sourceId });
    return c.json({ id, name: nextName, method: source.method, url: source.url, wsdlUrl: source.wsdlUrl, collectionId: source.collectionId, sortOrder: maxRow.maxOrder + 1, updatedAt: now }, 201);
  });

  api.get('/soap/saved/:id', (c) => {
    const uid = c.get('userId');
    const row = db
      .prepare(
        `SELECT id, name, method, url, wsdl_url AS wsdlUrl, headers_json AS headersJson,
                auth_encrypted AS authEncrypted, body, allow_private_network AS allowPrivateNetwork,
                created_at AS createdAt, updated_at AS updatedAt
         FROM soap_saved_requests WHERE id = ? AND owner_user_id = ?`,
      )
      .get(c.req.param('id'), uid) as
      | {
          id: string;
          name: string;
          method: 'GET' | 'POST';
          url: string;
          wsdlUrl: string | null;
          headersJson: string;
          authEncrypted: string | null;
          body: string;
          allowPrivateNetwork: number;
          createdAt: string;
          updatedAt: string;
        }
      | undefined;
    if (!row) return apiError(c, 'Saved SOAP request not found.', 404);
    const decoded = decryptAuthConfig(row.authEncrypted);
    return c.json({
      id: row.id,
      name: row.name,
      method: row.method,
      url: row.url,
      wsdlUrl: row.wsdlUrl,
      headers: parseStoredHeaders(row.headersJson),
      auth: decoded.auth,
      authDecryptError: Boolean(decoded.authDecryptError),
      body: row.body,
      allowPrivateNetwork: row.allowPrivateNetwork === 1,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  });

  api.post('/soap/saved', bodyLimit({ maxSize: MAX_SOAP_BODY_BYTES + 128 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      !isValidName(body.name, 120) ||
      typeof body.method !== 'string' ||
      !ALLOWED_SOAP_METHODS.has(body.method.trim().toUpperCase()) ||
      typeof body.url !== 'string' ||
      !body.url.trim()
    ) {
      return apiError(c, 'Invalid saved SOAP request payload.');
    }

    const headersJson = jsonHeaders(body.headers ?? []) ?? undefined;
    if (!headersJson) return apiError(c, 'Invalid headers.');
    const authCheck = validateAuthConfig(body.auth);
    if (!authCheck.ok) return apiError(c, authCheck.reason);

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const method = body.method.trim().toUpperCase() as 'GET' | 'POST';
    const wsdlUrl = normalizeWsdlUrl(body.wsdlUrl) ?? null;
    const reqBody = typeof body.body === 'string' ? body.body : '';
    let authEncrypted: string | null = null;
    try {
      authEncrypted = encryptAuthConfig(authCheck.auth);
    } catch {
      authEncrypted = null;
    }

    db.prepare(
      `INSERT INTO soap_saved_requests (id, owner_user_id, name, method, url, wsdl_url, headers_json, auth_encrypted, body, allow_private_network, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(id, uid, body.name.trim(), method, body.url.trim(), wsdlUrl, headersJson, authEncrypted, reqBody, body.allowPrivateNetwork ? 1 : 0, now, now);

    writeAudit('soap.saved_created', uid, uid, { requestId: id });
    return c.json({ id, name: body.name.trim(), method, url: body.url.trim(), wsdlUrl, updatedAt: now }, 201);
  });

  api.patch('/soap/saved/:id', bodyLimit({ maxSize: MAX_SOAP_BODY_BYTES + 128 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const existing = db.prepare('SELECT id FROM soap_saved_requests WHERE id = ? AND owner_user_id = ?').get(id, uid);
    if (!existing) return apiError(c, 'Saved SOAP request not found.', 404);

    const body = await parseBody(c);
    if (!isPlainObject(body)) return apiError(c, 'Invalid update payload.');
    const now = new Date().toISOString();

    if (body.name !== undefined) {
      if (!isValidName(body.name, 120)) return apiError(c, 'Name must be 1–120 characters.');
      db.prepare('UPDATE soap_saved_requests SET name = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(body.name.trim(), now, id, uid);
    }
    if (body.method !== undefined) {
      if (typeof body.method !== 'string' || !ALLOWED_SOAP_METHODS.has(body.method.trim().toUpperCase())) {
        return apiError(c, 'Method must be GET or POST.');
      }
      db.prepare('UPDATE soap_saved_requests SET method = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(body.method.trim().toUpperCase(), now, id, uid);
    }
    if (body.url !== undefined) {
      if (typeof body.url !== 'string' || !body.url.trim()) return apiError(c, 'URL is required.');
      db.prepare('UPDATE soap_saved_requests SET url = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(body.url.trim(), now, id, uid);
    }
    if (body.wsdlUrl !== undefined) {
      db.prepare('UPDATE soap_saved_requests SET wsdl_url = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(normalizeWsdlUrl(body.wsdlUrl) ?? null, now, id, uid);
    }
    if (body.headers !== undefined) {
      const headersJson = jsonHeaders(body.headers);
      if (!headersJson) return apiError(c, 'Invalid headers.');
      db.prepare('UPDATE soap_saved_requests SET headers_json = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(headersJson, now, id, uid);
    }
    if (body.auth !== undefined) {
      const authCheck = validateAuthConfig(body.auth);
      if (!authCheck.ok) return apiError(c, authCheck.reason);
      let authEncrypted: string | null = null;
      try {
        authEncrypted = encryptAuthConfig(authCheck.auth);
      } catch {
        authEncrypted = null;
      }
      db.prepare('UPDATE soap_saved_requests SET auth_encrypted = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(authEncrypted, now, id, uid);
    }
    if (body.body !== undefined) {
      if (typeof body.body !== 'string') return apiError(c, 'Invalid body.');
      db.prepare('UPDATE soap_saved_requests SET body = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(body.body, now, id, uid);
    }
    if (body.allowPrivateNetwork !== undefined) {
      db.prepare('UPDATE soap_saved_requests SET allow_private_network = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(body.allowPrivateNetwork ? 1 : 0, now, id, uid);
    }
    if (body.collectionId !== undefined) {
      if (body.collectionId !== null && typeof body.collectionId !== 'string') {
        return apiError(c, 'Invalid collectionId.');
      }
      if (body.collectionId !== null) {
        const ownedCol = db.prepare('SELECT id FROM soap_collections WHERE id = ? AND owner_user_id = ?').get(body.collectionId, uid);
        if (!ownedCol) return apiError(c, 'Collection not found.', 404);
      }
      db.prepare('UPDATE soap_saved_requests SET collection_id = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(body.collectionId, now, id, uid);
    }
    return c.json({ ok: true, updatedAt: now });
  });

  api.delete('/soap/saved/:id', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const res = db.prepare('DELETE FROM soap_saved_requests WHERE id = ? AND owner_user_id = ?').run(id, uid);
    if (!res.changes) return apiError(c, 'Saved SOAP request not found.', 404);
    writeAudit('soap.saved_deleted', uid, uid, { requestId: id });
    return c.json({ ok: true });
  });

  // ---- Isolated SOAP history ----
  api.get('/soap/history/export', (c) => {
    const uid = c.get('userId');
    const rawFormat = (c.req.query('format') ?? 'xml').toLowerCase();
    if (rawFormat !== 'xml' && rawFormat !== 'txt') {
      return apiError(c, 'Export format must be xml or txt.', 400);
    }
    const format: 'xml' | 'txt' = rawFormat;
    const redact = c.req.query('redact') === 'true';
    const rows = db
      .prepare(
        `SELECT id, method, url, wsdl_url AS wsdlUrl, headers_json AS headersJson, body,
                allow_private_network AS allowPrivateNetwork, auth_encrypted AS authEncrypted,
                response_status AS responseStatus, response_status_text AS responseStatusText,
                response_time_ms AS responseTimeMs, response_size_bytes AS responseSizeBytes,
                response_headers_json AS responseHeadersJson, response_body AS responseBody,
                response_body_truncated AS responseBodyTruncated, created_at AS createdAt
         FROM soap_history WHERE owner_user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      )
      .all(uid, historyLimit()) as Array<{
      id: string;
      method: string;
      url: string;
      wsdlUrl: string | null;
      headersJson: string;
      body: string;
      allowPrivateNetwork: number;
      authEncrypted: string | null;
      responseStatus: number;
      responseStatusText: string;
      responseTimeMs: number;
      responseSizeBytes: number;
      responseHeadersJson: string;
      responseBody: string;
      responseBodyTruncated: number;
      createdAt: string;
    }>;

    const entries = rows.map((row) => {
      const reqHeaders = parseStoredHeaders(row.headersJson).map((h) => ({
        ...h,
        value: redact && isSensitiveHeader(h.key) ? '[REDACTED]' : h.value,
      }));
      let resHeaders: Record<string, string> = {};
      try {
        const parsed: unknown = JSON.parse(row.responseHeadersJson);
        if (isPlainObject(parsed)) {
          resHeaders = redact ? redactHeaders(parsed) : (parsed as Record<string, string>);
        }
      } catch { /* ignore */ }
      const decoded = decryptAuthConfig(row.authEncrypted);
      return {
        id: row.id,
        method: row.method,
        url: row.url,
        wsdlUrl: row.wsdlUrl,
        headers: reqHeaders,
        auth: redact ? redactAuthConfig(decoded.auth) : decoded.auth,
        body: row.body,
        allowPrivateNetwork: row.allowPrivateNetwork === 1,
        response: {
          status: row.responseStatus,
          statusText: row.responseStatusText,
          timeMs: row.responseTimeMs,
          sizeBytes: row.responseSizeBytes,
          headers: resHeaders,
          body: row.responseBody,
          truncated: row.responseBodyTruncated === 1,
        },
        createdAt: row.createdAt,
      };
    });

    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'xml') {
      const exportedAt = new Date().toISOString();
      const xmlEntries = entries
        .map((e) => {
          const reqHeaderNodes = e.headers
            .map((h) => `      <header key="${escapeXml(h.key)}" enabled="${h.enabled}">${escapeXml(h.value)}</header>`)
            .join('\n');
          const resHeaderNodes = Object.entries(e.response.headers)
            .map(([k, v]) => `      <header key="${escapeXml(k)}">${escapeXml(v)}</header>`)
            .join('\n');
          return [
            `  <entry id="${escapeXml(e.id)}" createdAt="${escapeXml(e.createdAt)}">`,
            `    <request method="${escapeXml(e.method)}" url="${escapeXml(e.url)}"${e.wsdlUrl ? ` wsdlUrl="${escapeXml(e.wsdlUrl)}"` : ''} allowPrivateNetwork="${e.allowPrivateNetwork}">`,
            `      <headers>`,
            reqHeaderNodes,
            `      </headers>`,
            `      <auth type="${escapeXml(e.auth.type)}" />`,
            `      <body>${xmlCdata(e.body)}</body>`,
            `    </request>`,
            `    <response status="${e.response.status}" statusText="${escapeXml(e.response.statusText)}" timeMs="${e.response.timeMs}" sizeBytes="${e.response.sizeBytes}" truncated="${e.response.truncated}">`,
            `      <headers>`,
            resHeaderNodes,
            `      </headers>`,
            `      <body>${xmlCdata(e.response.body)}</body>`,
            `    </response>`,
            `  </entry>`,
          ].join('\n');
        })
        .join('\n');
      const content = `<?xml version="1.0" encoding="utf-8"?>\n<soapHistory exportedAt="${escapeXml(exportedAt)}" redacted="${redact}" count="${entries.length}">\n${xmlEntries}\n</soapHistory>\n`;
      c.header('Content-Type', 'application/xml; charset=utf-8');
      c.header('Content-Disposition', `attachment; filename="apiman-soap-history-${stamp}.xml"`);
      return c.body(content);
    }
    const text = entries
      .map(
        (e) =>
          `=== ${e.createdAt} | ${e.method} ${e.url}${e.wsdlUrl ? ` (WSDL: ${e.wsdlUrl})` : ''} | ${e.response.status} ${e.response.statusText} (${e.response.timeMs} ms) ===\n${e.body ? `Request Body:\n${e.body}\n` : ''}Response Body:\n${e.response.body}`,
      )
      .join('\n\n');
    c.header('Content-Type', 'text/plain; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="apiman-soap-history-${stamp}.txt"`);
    return c.body(text);
  });

  api.get('/soap/history', (c) => {
    const uid = c.get('userId');
    const items = db
      .prepare(
        `SELECT id, method, url, wsdl_url AS wsdlUrl, response_status AS status, response_time_ms AS timeMs, created_at AS createdAt
         FROM soap_history WHERE owner_user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
      )
      .all(uid, historyLimit());
    return c.json({ items });
  });

  api.get('/soap/history/:id', (c) => {
    const uid = c.get('userId');
    const row = db
      .prepare(
        `SELECT id, method, url, wsdl_url AS wsdlUrl, headers_json AS headersJson, auth_encrypted AS authEncrypted,
                body, allow_private_network AS allowPrivateNetwork,
                response_status AS responseStatus, response_status_text AS responseStatusText,
                response_time_ms AS responseTimeMs, response_size_bytes AS responseSizeBytes,
                response_headers_json AS responseHeadersJson, response_body AS responseBody,
                response_body_truncated AS responseBodyTruncated, created_at AS createdAt
         FROM soap_history WHERE id = ? AND owner_user_id = ?`,
      )
      .get(c.req.param('id'), uid) as
      | {
          id: string;
          method: 'GET' | 'POST';
          url: string;
          wsdlUrl: string | null;
          headersJson: string;
          authEncrypted: string | null;
          body: string;
          allowPrivateNetwork: number;
          responseStatus: number;
          responseStatusText: string;
          responseTimeMs: number;
          responseSizeBytes: number;
          responseHeadersJson: string;
          responseBody: string;
          responseBodyTruncated: number;
          createdAt: string;
        }
      | undefined;
    if (!row) return apiError(c, 'SOAP history entry not found.', 404);
    const decoded = decryptAuthConfig(row.authEncrypted);
    let resHeaders: Record<string, string> = {};
    try {
      const parsed: unknown = JSON.parse(row.responseHeadersJson);
      if (isPlainObject(parsed)) resHeaders = parsed as Record<string, string>;
    } catch { /* ignore */ }
    return c.json({
      id: row.id,
      method: row.method,
      url: row.url,
      wsdlUrl: row.wsdlUrl,
      headers: parseStoredHeaders(row.headersJson),
      auth: decoded.auth,
      authDecryptError: Boolean(decoded.authDecryptError),
      body: row.body,
      allowPrivateNetwork: row.allowPrivateNetwork === 1,
      responseBodyTruncated: row.responseBodyTruncated === 1,
      response: {
        status: row.responseStatus,
        statusText: row.responseStatusText,
        timeMs: row.responseTimeMs,
        sizeBytes: row.responseSizeBytes,
        headers: resHeaders,
        body: row.responseBody,
      },
      createdAt: row.createdAt,
    });
  });

  api.delete('/soap/history/:id', (c) => {
    const uid = c.get('userId');
    const res = db.prepare('DELETE FROM soap_history WHERE id = ? AND owner_user_id = ?').run(c.req.param('id'), uid);
    return res.changes ? c.json({ ok: true }) : apiError(c, 'SOAP history entry not found.', 404);
  });

  api.delete('/soap/history', (c) => {
    const uid = c.get('userId');
    db.prepare('DELETE FROM soap_history WHERE owner_user_id = ?').run(uid);
    return c.json({ ok: true });
  });

  // ---- SOAP snapshots ----
  api.get('/soap/saved/:id/snapshots', (c) => {
    const uid = c.get('userId');
    const reqId = c.req.param('id');
    const owned = db.prepare('SELECT id FROM soap_saved_requests WHERE id = ? AND owner_user_id = ?').get(reqId, uid);
    if (!owned) return apiError(c, 'Saved SOAP request not found.', 404);
    const rows = db
      .prepare(
        `SELECT id, soap_request_id AS requestId, label, status_code AS statusCode,
                headers_json AS headersJson, body, body_truncated AS bodyTruncated, created_at AS createdAt
         FROM soap_snapshots WHERE soap_request_id = ? AND owner_user_id = ? ORDER BY created_at DESC, rowid DESC`,
      )
      .all(reqId, uid) as Array<{
      id: string;
      requestId: string;
      label: string;
      statusCode: number;
      headersJson: string;
      body: string;
      bodyTruncated: number;
      createdAt: string;
    }>;
    return c.json({
      items: rows.map((row) => {
        let headers: Record<string, string> = {};
        try {
          const parsed: unknown = JSON.parse(row.headersJson);
          if (isPlainObject(parsed)) headers = parsed as Record<string, string>;
        } catch { /* ignore */ }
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
      }),
      maxSnapshots: MAX_SOAP_SNAPSHOTS,
    });
  });

  api.post('/soap/saved/:id/snapshots', bodyLimit({ maxSize: 1024 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const reqId = c.req.param('id');
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      !isValidName(body.label, 120) ||
      typeof body.statusCode !== 'number' ||
      !Number.isInteger(body.statusCode) ||
      body.statusCode < 100 ||
      body.statusCode > 599 ||
      typeof body.body !== 'string' ||
      (body.headers !== undefined && !isPlainObject(body.headers))
    ) {
      return apiError(c, 'Invalid SOAP snapshot payload.');
    }

    const label = body.label.trim();
    const statusCode = body.statusCode;
    const safeHeaders = body.headers ? redactHeaders(body.headers) : {};
    const maxBodyBytes = Math.max(1024, Number(process.env.APIMAN_HISTORY_MAX_BODY_BYTES) || 1_048_576);
    const { value: savedBody, truncated } = truncateUtf8(body.body, maxBodyBytes);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    const outcome = db.transaction(() => {
      const owned = db.prepare('SELECT id FROM soap_saved_requests WHERE id = ? AND owner_user_id = ?').get(reqId, uid);
      if (!owned) return { ok: false as const, status: 404 as const, error: 'Saved SOAP request not found.' };
      const countRow = db
        .prepare('SELECT COUNT(*) AS count FROM soap_snapshots WHERE soap_request_id = ? AND owner_user_id = ?')
        .get(reqId, uid) as { count: number };
      if (countRow.count >= MAX_SOAP_SNAPSHOTS) {
        return { ok: false as const, status: 409 as const, error: `Snapshot limit reached (${MAX_SOAP_SNAPSHOTS} max per request).` };
      }
      db.prepare(
        `INSERT INTO soap_snapshots (id, soap_request_id, owner_user_id, label, status_code, headers_json, body, body_truncated, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, reqId, uid, label, statusCode, JSON.stringify(safeHeaders), savedBody, truncated ? 1 : 0, now);
      writeAudit('soap.snapshot_created', uid, uid, { snapshotId: id, requestId: reqId });
      return { ok: true as const };
    }).immediate();

    if (!outcome.ok) return apiError(c, outcome.error, outcome.status);
    return c.json({ id, requestId: reqId, label, statusCode, headers: safeHeaders, body: savedBody, bodyTruncated: truncated, createdAt: now }, 201);
  });

  api.delete('/soap/snapshots/:id', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const res = db.prepare('DELETE FROM soap_snapshots WHERE id = ? AND owner_user_id = ?').run(id, uid);
    if (!res.changes) return apiError(c, 'SOAP snapshot not found.', 404);
    writeAudit('soap.snapshot_deleted', uid, uid, { snapshotId: id });
    return c.json({ ok: true });
  });
}
