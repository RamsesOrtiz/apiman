import crypto from 'node:crypto';
import process from 'node:process';
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getUserById, writeAudit } from '../auth.js';
import { db } from '../db.js';
import { requireFeature, userHasFeature } from '../features.js';
import { ALLOWED_METHODS, type HttpMethod } from '../types.js';
import {
  apiError,
  isPlainObject,
  mockRateLimitMax,
  mockRateLimitWindowMs,
  mocksLimitPerUser,
  parseBody,
  type KV,
} from './shared.js';

const MAX_MOCK_BODY_BYTES = 512 * 1024;
const MAX_MOCK_HEADERS = 50;
const MAX_MOCK_DELAY_MS = 5000;
const SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HEADER_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const INVALID_HEADER_VALUE_PATTERN = /[^\x20-\x7e\x80-\xff\t]/;
const FORBIDDEN_RESPONSE_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
  'proxy-authenticate',
  'proxy-authorization',
  'x-content-type-options',
  'cache-control',
  'content-security-policy',
  'set-cookie',
]);
const NO_BODY_STATUSES = new Set([204, 304]);

interface MockRow {
  id: string;
  ownerUserId: string;
  name: string;
  method: HttpMethod;
  statusCode: number;
  headersJson: string;
  body: string;
  delayMs: number;
  isActive: number;
  hitCount: number;
  lastCalledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const mockHitWindows = new Map<string, number[]>();

function checkMockRateLimit(bucketKey: string): { allowed: boolean; retryAfterSeconds: number } {
  const maxHits = mockRateLimitMax();
  const windowMs = mockRateLimitWindowMs();
  const now = Date.now();
  const cutoff = now - windowMs;
  if (mockHitWindows.size > 500) {
    for (const [key, timestamps] of mockHitWindows) {
      const alive = timestamps.filter((ts) => ts > cutoff);
      if (alive.length === 0) mockHitWindows.delete(key);
      else mockHitWindows.set(key, alive);
    }
  }
  const recent = (mockHitWindows.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= maxHits) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    mockHitWindows.set(bucketKey, recent);
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(now);
  mockHitWindows.set(bucketKey, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

function buildMockPath(username: string, method: string, name: string): string {
  return `/api/mock/${encodeURIComponent(username.toLowerCase())}/${method.toLowerCase()}/${encodeURIComponent(name)}`;
}

function getMockBaseUrl(requestUrl?: string): string {
  if (requestUrl) {
    try {
      return new URL(requestUrl).origin;
    } catch { /* fallback below */ }
  }
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT) || 3001;
  return `http://${host}:${port}`;
}

function parseStoredHeaders(headersJson: string): KV[] {
  try {
    const parsed: unknown = JSON.parse(headersJson);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (row): row is KV =>
          isPlainObject(row) &&
          typeof row.key === 'string' &&
          typeof row.value === 'string' &&
          typeof row.enabled === 'boolean',
      );
    }
  } catch { /* ignore */ }
  return [];
}

function serializeMock(row: MockRow, username: string) {
  return {
    id: row.id,
    name: row.name,
    method: row.method,
    statusCode: row.statusCode,
    headers: parseStoredHeaders(row.headersJson),
    body: row.body,
    delayMs: row.delayMs,
    isActive: row.isActive === 1,
    hitCount: row.hitCount,
    lastCalledAt: row.lastCalledAt,
    path: buildMockPath(username, row.method, row.name),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

interface ValidationResult {
  ok: true;
  value: {
    name: string;
    method: HttpMethod;
    statusCode: number;
    headersJson: string;
    body: string;
    delayMs: number;
    isActive: boolean;
  };
}

function validateMockInput(
  input: Record<string, unknown>,
): ValidationResult | { ok: false; error: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};

  const rawName = typeof input.name === 'string' ? input.name.trim() : '';
  if (!rawName || rawName.length > 64 || !SLUG_PATTERN.test(rawName)) {
    fieldErrors.name = 'Name must be 1–64 chars using letters, numbers, dots, underscores, or hyphens (starting with a letter or number).';
  }

  const rawMethod = typeof input.method === 'string' ? input.method.trim().toUpperCase() : '';
  if (!ALLOWED_METHODS.includes(rawMethod as HttpMethod)) {
    fieldErrors.method = `Method must be one of: ${ALLOWED_METHODS.join(', ')}.`;
  }

  const statusCode = input.statusCode;
  if (typeof statusCode !== 'number' || !Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599) {
    fieldErrors.statusCode = 'Status code must be an integer between 100 and 599.';
  }

  const delayMs = input.delayMs === undefined ? 0 : input.delayMs;
  if (typeof delayMs !== 'number' || !Number.isInteger(delayMs) || delayMs < 0 || delayMs > MAX_MOCK_DELAY_MS) {
    fieldErrors.delayMs = `Delay must be an integer between 0 and ${MAX_MOCK_DELAY_MS} ms.`;
  }

  const body = typeof input.body === 'string' ? input.body : '';
  if (typeof input.body !== 'string') {
    fieldErrors.body = 'Response body must be a string.';
  } else if (Buffer.byteLength(body, 'utf8') > MAX_MOCK_BODY_BYTES) {
    fieldErrors.body = 'Response body must not exceed 512 KiB.';
  }

  const rawHeaders = input.headers === undefined ? [] : input.headers;
  const cleanHeaders: KV[] = [];
  let declaresJson = false;
  if (!Array.isArray(rawHeaders) || rawHeaders.length > MAX_MOCK_HEADERS) {
    fieldErrors.headers = `Headers must be an array of at most ${MAX_MOCK_HEADERS} rows.`;
  } else {
    for (let i = 0; i < rawHeaders.length; i += 1) {
      const row = rawHeaders[i];
      if (!isPlainObject(row) || typeof row.key !== 'string' || typeof row.value !== 'string' || typeof row.enabled !== 'boolean') {
        fieldErrors.headers = `Header row ${i + 1} is invalid.`;
        break;
      }
      if (/[\r\n]/.test(row.key + row.value) || INVALID_HEADER_VALUE_PATTERN.test(row.value)) {
        fieldErrors.headers = `Header row ${i + 1} contains invalid control or non-Latin-1 characters.`;
        break;
      }
      const key = row.key.trim();
      if (row.enabled && key) {
        if (!HEADER_NAME_PATTERN.test(key)) {
          fieldErrors.headers = `Header name "${key}" contains invalid characters.`;
          break;
        }
        const lower = key.toLowerCase();
        if (FORBIDDEN_RESPONSE_HEADERS.has(lower)) {
          fieldErrors.headers = `Header "${key}" is managed by the server and cannot be overridden.`;
          break;
        }
        if (lower === 'content-type' && /\bjson\b/i.test(row.value)) {
          declaresJson = true;
        }
      }
      if (row.key.length > 256 || row.value.length > 8192) {
        fieldErrors.headers = `Header row ${i + 1} exceeds maximum length.`;
        break;
      }
      cleanHeaders.push({ key: row.key, value: row.value, enabled: row.enabled });
    }
  }

  if (declaresJson && body.trim() && !fieldErrors.body) {
    try {
      JSON.parse(body);
    } catch {
      fieldErrors.body = 'Response body must be valid JSON when Content-Type is JSON.';
    }
  }

  const isActive = input.isActive === undefined ? true : input.isActive;
  if (typeof isActive !== 'boolean') {
    fieldErrors.isActive = 'Active flag must be a boolean.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    const firstError = Object.values(fieldErrors)[0]!;
    return { ok: false, error: firstError, fieldErrors };
  }

  return {
    ok: true,
    value: {
      name: rawName,
      method: rawMethod as HttpMethod,
      statusCode: statusCode as number,
      headersJson: JSON.stringify(cleanHeaders),
      body,
      delayMs: delayMs as number,
      isActive: isActive as boolean,
    },
  };
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(true);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function mockUnavailable(c: Context): Response {
  return c.json({ error: 'Mock endpoint could not be reached.' }, 404);
}

/** Public-facing local mock responder mounted BEFORE `createDataApi()`. Requires owner to have an active DB session. */
export async function handlePublicMockRequest(c: Context): Promise<Response> {
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');

  const rawUsername = c.req.param('username')?.trim() ?? '';
  const rawMethodParam = (c.req.param('method') ?? '').trim().toUpperCase();
  const rawName = c.req.param('name')?.trim() ?? '';

  if (!ALLOWED_METHODS.includes(rawMethodParam as HttpMethod)) {
    return c.json({ error: `Invalid mock method "${rawMethodParam}".` }, 400);
  }
  if (c.req.method.toUpperCase() !== rawMethodParam) {
    c.header('Allow', rawMethodParam);
    return c.json({ error: `Method not allowed. Expected ${rawMethodParam}.` }, 405);
  }

  if (!rawName || rawName.length > 64 || !SLUG_PATTERN.test(rawName)) {
    return mockUnavailable(c);
  }

  const owner = db
    .prepare('SELECT id, username, role, is_active AS isActive FROM users WHERE username = ? COLLATE NOCASE LIMIT 1')
    .get(rawUsername) as { id: string; username: string; role: 'admin' | 'user'; isActive: number } | undefined;
  if (!owner || owner.isActive !== 1) {
    return mockUnavailable(c);
  }

  if (!userHasFeature(owner.id, 'mocks', owner.role)) {
    return mockUnavailable(c);
  }

  const activeSession = db
    .prepare('SELECT 1 FROM sessions WHERE user_id = ? AND expires_at > ? LIMIT 1')
    .get(owner.id, Date.now());
  if (!activeSession) {
    return mockUnavailable(c);
  }

  const row = db
    .prepare(
      `SELECT id, owner_user_id AS ownerUserId, name, method, status_code AS statusCode,
      headers_json AS headersJson, body, delay_ms AS delayMs, is_active AS isActive,
      hit_count AS hitCount, last_called_at AS lastCalledAt, created_at AS createdAt, updated_at AS updatedAt
      FROM mock_endpoints
      WHERE owner_user_id = ? AND method = ? AND name = ? COLLATE NOCASE AND is_active = 1 LIMIT 1`,
    )
    .get(owner.id, rawMethodParam, rawName) as MockRow | undefined;
  if (!row) {
    return mockUnavailable(c);
  }

  const rate = checkMockRateLimit(`${owner.id}:${row.id}`);
  if (!rate.allowed) {
    c.header('Retry-After', String(rate.retryAfterSeconds));
    return c.json({ error: 'Mock rate limit exceeded. Try again later.' }, 429);
  }

  if (row.delayMs > 0) {
    const completed = await sleepAbortable(row.delayMs, c.req.raw.signal);
    if (!completed) return c.json({ error: 'Request cancelled.' }, 400);
  }

  db.prepare('UPDATE mock_endpoints SET hit_count = hit_count + 1, last_called_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    row.id,
  );

  const responseHeaders = new Headers();
  for (const header of parseStoredHeaders(row.headersJson)) {
    if (!header.enabled) continue;
    const key = header.key.trim();
    if (!key || !HEADER_NAME_PATTERN.test(key) || FORBIDDEN_RESPONSE_HEADERS.has(key.toLowerCase())) continue;
    if (/[\r\n]/.test(key + header.value) || INVALID_HEADER_VALUE_PATTERN.test(header.value)) continue;
    responseHeaders.set(key, header.value);
  }

  // Always enforce security headers AFTER user-defined headers so mocks cannot override them.
  responseHeaders.set('Cache-Control', 'no-store');
  responseHeaders.set('X-Content-Type-Options', 'nosniff');
  responseHeaders.set('Content-Security-Policy', 'sandbox');

  const suppressBody = row.method === 'HEAD' || NO_BODY_STATUSES.has(row.statusCode);
  return new Response(suppressBody ? null : row.body, {
    status: row.statusCode,
    headers: responseHeaders,
  });
}

export function registerMockRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  const mocksGuard = requireFeature('mocks');
  api.use('/mocks', mocksGuard);
  api.use('/mocks/*', mocksGuard);

  api.get('/mocks', (c) => {
    const uid = c.get('userId');
    const user = getUserById(uid);
    if (!user) return apiError(c, 'User not found.', 404);
    const rows = db
      .prepare(
        `SELECT id, owner_user_id AS ownerUserId, name, method, status_code AS statusCode,
        headers_json AS headersJson, body, delay_ms AS delayMs, is_active AS isActive,
        hit_count AS hitCount, last_called_at AS lastCalledAt, created_at AS createdAt, updated_at AS updatedAt
        FROM mock_endpoints WHERE owner_user_id = ? ORDER BY updated_at DESC, name COLLATE NOCASE`,
      )
      .all(uid) as MockRow[];
    return c.json({
      items: rows.map((row) => serializeMock(row, user.username)),
      count: rows.length,
      limit: mocksLimitPerUser(),
      username: user.username.toLowerCase(),
      baseUrl: getMockBaseUrl(c.req.url),
      rateLimitMax: mockRateLimitMax(),
      rateLimitWindowMs: mockRateLimitWindowMs(),
    });
  });

  api.post('/mocks', bodyLimit({ maxSize: 600 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const user = getUserById(uid);
    if (!user) return apiError(c, 'User not found.', 404);

    const body = await parseBody(c);
    if (!isPlainObject(body)) return apiError(c, 'Invalid mock payload.');
    const checked = validateMockInput(body);
    if (!checked.ok) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: checked.error, fieldErrors: checked.fieldErrors }, 400);
    }

    const limit = mocksLimitPerUser();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const outcome = db.transaction((): { status: 'created' } | { status: 'limit' } | { status: 'duplicate' } => {
      const currentCount = (
        db.prepare('SELECT count(*) AS count FROM mock_endpoints WHERE owner_user_id = ?').get(uid) as { count: number }
      ).count;
      if (currentCount >= limit) {
        return { status: 'limit' };
      }

      const dup = db
        .prepare('SELECT 1 FROM mock_endpoints WHERE owner_user_id = ? AND method = ? AND name = ? COLLATE NOCASE')
        .get(uid, checked.value.method, checked.value.name);
      if (dup) {
        return { status: 'duplicate' };
      }

      db.prepare(
        `INSERT INTO mock_endpoints(id, owner_user_id, name, method, status_code, headers_json, body, delay_ms, is_active, hit_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      ).run(
        id,
        uid,
        checked.value.name,
        checked.value.method,
        checked.value.statusCode,
        checked.value.headersJson,
        checked.value.body,
        checked.value.delayMs,
        checked.value.isActive ? 1 : 0,
        now,
        now,
      );
      return { status: 'created' };
    }).immediate();

    if (outcome.status === 'limit') {
      return apiError(c, `Mock limit reached: maximum ${limit} mocks per user.`, 400);
    }
    if (outcome.status === 'duplicate') {
      return c.json({ error: `A ${checked.value.method} mock named "${checked.value.name}" already exists.`, fieldErrors: { name: 'Duplicate method and name.' } }, 409);
    }

    writeAudit('mock.created', uid, uid, {
      mockId: id,
      name: checked.value.name,
      method: checked.value.method,
      statusCode: checked.value.statusCode,
    });

    const created = db
      .prepare(
        `SELECT id, owner_user_id AS ownerUserId, name, method, status_code AS statusCode,
        headers_json AS headersJson, body, delay_ms AS delayMs, is_active AS isActive,
        hit_count AS hitCount, last_called_at AS lastCalledAt, created_at AS createdAt, updated_at AS updatedAt
        FROM mock_endpoints WHERE id = ?`,
      )
      .get(id) as MockRow;
    return c.json(serializeMock(created, user.username), 201);
  });

  api.patch('/mocks/:id', bodyLimit({ maxSize: 600 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const user = getUserById(uid);
    if (!user) return apiError(c, 'User not found.', 404);
    const id = c.req.param('id');
    const current = db
      .prepare(
        `SELECT id, owner_user_id AS ownerUserId, name, method, status_code AS statusCode,
        headers_json AS headersJson, body, delay_ms AS delayMs, is_active AS isActive,
        hit_count AS hitCount, last_called_at AS lastCalledAt, created_at AS createdAt, updated_at AS updatedAt
        FROM mock_endpoints WHERE id = ? AND owner_user_id = ?`,
      )
      .get(id, uid) as MockRow | undefined;
    if (!current) return apiError(c, 'Mock endpoint not found.', 404);

    const body = await parseBody(c);
    if (!isPlainObject(body)) return apiError(c, 'Invalid mock update payload.');

    const merged = {
      name: body.name === undefined ? current.name : body.name,
      method: body.method === undefined ? current.method : body.method,
      statusCode: body.statusCode === undefined ? current.statusCode : body.statusCode,
      headers: body.headers === undefined ? parseStoredHeaders(current.headersJson) : body.headers,
      body: body.body === undefined ? current.body : body.body,
      delayMs: body.delayMs === undefined ? current.delayMs : body.delayMs,
      isActive: body.isActive === undefined ? current.isActive === 1 : body.isActive,
    };
    const checked = validateMockInput(merged);
    if (!checked.ok) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: checked.error, fieldErrors: checked.fieldErrors }, 400);
    }

    const dup = db
      .prepare('SELECT 1 FROM mock_endpoints WHERE owner_user_id = ? AND method = ? AND name = ? COLLATE NOCASE AND id != ?')
      .get(uid, checked.value.method, checked.value.name, id);
    if (dup) {
      return c.json({ error: `A ${checked.value.method} mock named "${checked.value.name}" already exists.`, fieldErrors: { name: 'Duplicate method and name.' } }, 409);
    }

    db.prepare(
      `UPDATE mock_endpoints
      SET name = ?, method = ?, status_code = ?, headers_json = ?, body = ?, delay_ms = ?, is_active = ?, updated_at = ?
      WHERE id = ? AND owner_user_id = ?`,
    ).run(
      checked.value.name,
      checked.value.method,
      checked.value.statusCode,
      checked.value.headersJson,
      checked.value.body,
      checked.value.delayMs,
      checked.value.isActive ? 1 : 0,
      new Date().toISOString(),
      id,
      uid,
    );

    writeAudit('mock.updated', uid, uid, {
      mockId: id,
      name: checked.value.name,
      method: checked.value.method,
      statusCode: checked.value.statusCode,
      isActive: checked.value.isActive,
    });

    const updated = db
      .prepare(
        `SELECT id, owner_user_id AS ownerUserId, name, method, status_code AS statusCode,
        headers_json AS headersJson, body, delay_ms AS delayMs, is_active AS isActive,
        hit_count AS hitCount, last_called_at AS lastCalledAt, created_at AS createdAt, updated_at AS updatedAt
        FROM mock_endpoints WHERE id = ?`,
      )
      .get(id) as MockRow;
    return c.json(serializeMock(updated, user.username));
  });

  api.delete('/mocks/:id', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const current = db
      .prepare('SELECT id, name, method FROM mock_endpoints WHERE id = ? AND owner_user_id = ?')
      .get(id, uid) as { id: string; name: string; method: string } | undefined;
    if (!current) return apiError(c, 'Mock endpoint not found.', 404);
    db.prepare('DELETE FROM mock_endpoints WHERE id = ? AND owner_user_id = ?').run(id, uid);
    writeAudit('mock.deleted', uid, uid, { mockId: id, name: current.name, method: current.method });
    return c.json({ ok: true });
  });
}
