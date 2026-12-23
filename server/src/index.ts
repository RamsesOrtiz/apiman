import process from 'node:process';
import crypto from 'node:crypto';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import {
  AuthConfigError,
  AuthUnauthorizedError,
  issueBearerToken,
  verifyBearerHeader,
  initializeUsers,
  getUserByUsername,
  writeAudit,
} from './auth.js';
import { loadLocalEnv } from './env.js';
import {
  MAX_REQUEST_BODY_BYTES,
  ProxyUpstreamError,
  ProxyValidationError,
  executeProxyRequest,
} from './proxy.js';
import type { ExecuteRequest, TokenRequest } from './types.js';
import { db } from './db.js';
import { closeDatabase } from './db.js';
import { applyMigrations } from './migrations.js';
import { createDataApi } from './data-api.js';
import {
  checkLoginThrottle,
  clearLoginFailures,
  pruneLoginAttempts,
  recordLoginFailure,
} from './rate-limit.js';

loadLocalEnv();
await applyMigrations();
await initializeUsers();

const app = new Hono();

const ALLOWED_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const SESSION_COOKIE = 'apiman_session';

function isLocalUiRequest(origin: string | undefined, clientHeader: string | undefined): boolean {
  return typeof origin === 'string' && ALLOWED_ORIGINS.includes(origin) && clientHeader === 'local-ui';
}

function readSessionId(cookieHeader: string | undefined): string | undefined {
  const prefix = `${SESSION_COOKIE}=`;
  return cookieHeader
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

function sessionCookie(value: string, requestUrl: string): string {
  const secure = new URL(requestUrl).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api${secure}`;
}

function hashSessionId(id: string): string {
  return crypto.createHash('sha256').update(id).digest('hex');
}

function removeExpiredSessions(): void {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('DELETE FROM audit_events WHERE created_at < ?').run(new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString());
  pruneLoginAttempts();
}

removeExpiredSessions();
const sessionPruner = setInterval(removeExpiredSessions, 15 * 60_000);
sessionPruner.unref();

function findSession(rawId: string | undefined) {
  if (!rawId) return undefined;
  return db.prepare(`SELECT s.id, s.expires_at AS expiresAt, s.last_seen_at AS lastSeenAt,
    u.id AS userId, u.username, u.display_name AS displayName, u.role, u.is_active AS isActive
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`).get(hashSessionId(rawId)) as {
      id: string; expiresAt: number; lastSeenAt: number; userId: string; username: string;
      displayName: string; role: 'admin' | 'user'; isActive: number;
    } | undefined;
}

function recordFailedAuthAttempt(username: string, forwardedFor: string | undefined): void {
  recordLoginFailure(username, forwardedFor);
  writeAudit('auth.login_failed', null, getUserByUsername(username)?.id ?? null);
}

app.use(
  '/api/*',
  cors({
    origin: ALLOWED_ORIGINS,
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Apiman-Client'],
  }),
);

app.use('/api/auth/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  await next();
});

app.get('/api/health', (c) => {
  return c.json({ ok: true });
});

app.post(
  '/api/auth/token',
  bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) => c.json({ error: 'Request payload exceeds maximum allowed size.' }, 413),
  }),
  async (c) => {
    let body: TokenRequest;
    try {
      body = await c.req.json<TokenRequest>();
    } catch {
      return c.json({ error: 'Invalid JSON request body.' }, 400);
    }

    if (
      !body ||
      typeof body !== 'object' ||
      typeof body.username !== 'string' ||
      typeof body.password !== 'string' ||
      !body.username.trim() ||
      !body.password
    ) {
      return c.json({ error: 'Both username and password are required.' }, 400);
    }

    try {
      const username = body.username.trim();
      const forwardedFor = c.req.header('x-forwarded-for');
      const throttle = checkLoginThrottle(username, forwardedFor);
      if (!throttle.allowed) {
        c.header('Retry-After', String(throttle.retryAfterSeconds));
        return c.json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' }, 429);
      }
      const tokenResponse = await issueBearerToken(username, body.password);
      clearLoginFailures(username, forwardedFor);
      c.header('Cache-Control', 'no-store');
      return c.json(tokenResponse, 200);
    } catch (err) {
      if (err instanceof AuthConfigError) {
        return c.json({ error: err.message }, 503);
      }
      if (err instanceof AuthUnauthorizedError) {
        recordFailedAuthAttempt(body.username.trim(), c.req.header('x-forwarded-for'));
        return c.json({ error: err.message }, 401);
      }
      return c.json({ error: 'Unexpected authentication error.' }, 500);
    }
  },
);

app.post(
  '/api/execute',
  async (c, next) => {
    try {
      const authorization = c.req.header('authorization');
      if (authorization) {
        verifyBearerHeader(authorization);
      } else if (isLocalUiRequest(c.req.header('origin'), c.req.header('x-apiman-client'))) {
        const sessionId = readSessionId(c.req.header('cookie'));
        const session = findSession(sessionId);
        if (!session || session.expiresAt <= Date.now() || session.isActive !== 1) {
          if (sessionId) db.prepare('DELETE FROM sessions WHERE id = ?').run(hashSessionId(sessionId));
          throw new AuthUnauthorizedError('Login session expired. Please sign in again.');
        }
        if (Date.now() - session.lastSeenAt >= 60_000) db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(Date.now(), session.id);
        if (authorization) verifyBearerHeader(authorization);
      } else {
        throw new AuthUnauthorizedError('Missing or invalid Authorization header.');
      }
    } catch (err) {
      if (err instanceof AuthConfigError) {
        return c.json({ error: err.message }, 503);
      }
      if (err instanceof AuthUnauthorizedError) {
        return c.json({ error: err.message }, 401);
      }
      return c.json({ error: 'Unauthorized.' }, 401);
    }
    await next();
  },
  bodyLimit({
    maxSize: MAX_REQUEST_BODY_BYTES + 64 * 1024,
    onError: (c) => c.json({ error: 'Request payload exceeds maximum allowed size.' }, 413),
  }),
  async (c) => {
    c.header('Cache-Control', 'no-store');
    let payload: ExecuteRequest;
    try {
      payload = await c.req.json<ExecuteRequest>();
    } catch {
      return c.json({ error: 'Invalid JSON request body.' }, 400);
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return c.json({ error: 'Request body must be a JSON object.' }, 400);
    }

    try {
      const result = await executeProxyRequest(payload);
      const isUiSession = !c.req.header('authorization') && isLocalUiRequest(c.req.header('origin'), c.req.header('x-apiman-client'));
      if (isUiSession) {
        const rawId = readSessionId(c.req.header('cookie'));
        const session = findSession(rawId);
        if (session) {
          try {
            const headers = Array.isArray(payload.requestHeaders)
              ? payload.requestHeaders.slice(0, 100).flatMap((header) => header && typeof header.key === 'string' && typeof header.value === 'string' && typeof header.enabled === 'boolean' ? [{ key: header.key, value: header.value, enabled: header.enabled }] : [])
              : Object.entries(payload.headers ?? {}).map(([key, value]) => ({ key, value, enabled: true }));
            const rawBody = Buffer.from(result.body, 'utf8');
            const maxBodyBytes = Math.max(0, Number(process.env.APIMAN_HISTORY_MAX_BODY_BYTES) || 1_048_576);
            const truncated = rawBody.length > maxBodyBytes;
            const savedBody = truncated ? rawBody.subarray(0, maxBodyBytes).toString('utf8') : result.body;
            const historyId = crypto.randomUUID();
            const configuredHistoryLimit = Number(process.env.APIMAN_HISTORY_LIMIT);
            const historyLimit = Math.min(1000, Math.max(10, Math.floor(Number.isFinite(configuredHistoryLimit) ? configuredHistoryLimit : 100)));
            const requestBody = typeof payload.body === 'string' ? payload.body : '';
            db.transaction(() => {
              db.prepare(`INSERT INTO request_history(id, user_id, workspace_id, method, url, headers_json, body,
                allow_private_network, response_status, response_status_text, response_time_ms, response_size_bytes,
                response_headers_json, response_body, response_body_truncated, created_at)
                VALUES (?, ?, (SELECT id FROM workspaces WHERE owner_user_id=? AND is_default=1 LIMIT 1), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .run(historyId, session.userId, session.userId, payload.method, payload.url, JSON.stringify(headers), requestBody,
                  payload.allowPrivateNetwork ? 1 : 0, result.status, result.statusText, result.timeMs, result.sizeBytes,
                  JSON.stringify(result.headers), savedBody, truncated ? 1 : 0, new Date().toISOString());
              db.prepare(`DELETE FROM request_history WHERE user_id=? AND id NOT IN
                (SELECT id FROM request_history WHERE user_id=? ORDER BY created_at DESC LIMIT ?)`).run(session.userId, session.userId, historyLimit);
            }).immediate();
            return c.json({ ...result, historyId }, 200);
          } catch (historyError) {
            console.error('Could not record request history:', historyError instanceof Error ? historyError.message : 'unknown error');
          }
        }
      }
      return c.json(result, 200);
    } catch (err) {
      if (err instanceof ProxyValidationError) {
        return c.json({ error: err.message }, err.statusCode);
      }
      if (err instanceof ProxyUpstreamError) {
        return c.json({ error: err.message }, err.statusCode);
      }
      return c.json({ error: 'Unexpected proxy error.' }, 500);
    }
  },
);

app.get('/api/auth/session', (c) => {
  const sessionId = readSessionId(c.req.header('cookie'));
  const session = findSession(sessionId);
  if (session && session.expiresAt > Date.now() && session.isActive === 1) {
    c.header('Cache-Control', 'no-store');
    return c.json({ authenticated: true, displayName: session.displayName, user: { id: session.userId, username: session.username, displayName: session.displayName, role: session.role } });
  }
  if (sessionId) db.prepare('DELETE FROM sessions WHERE id = ?').run(hashSessionId(sessionId));
  c.header('Cache-Control', 'no-store');
  return c.json({ authenticated: false });
});

app.post(
  '/api/auth/session',
  bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) => c.json({ error: 'Request payload exceeds maximum allowed size.' }, 413),
  }),
  async (c) => {
    if (!isLocalUiRequest(c.req.header('origin'), c.req.header('x-apiman-client'))) {
      return c.json({ error: 'Sign-in is available only from the local apiman UI.' }, 403);
    }

    let body: TokenRequest;
    try {
      body = await c.req.json<TokenRequest>();
    } catch {
      return c.json({ error: 'Invalid JSON request body.' }, 400);
    }

    if (
      !body ||
      typeof body !== 'object' ||
      typeof body.username !== 'string' ||
      typeof body.password !== 'string' ||
      !body.username.trim() ||
      !body.password
    ) {
      return c.json({ error: 'Both username and password are required.' }, 400);
    }

    try {
      const username = body.username.trim();
      const forwardedFor = c.req.header('x-forwarded-for');
      const throttle = checkLoginThrottle(username, forwardedFor);
      if (!throttle.allowed) {
        c.header('Retry-After', String(throttle.retryAfterSeconds));
        return c.json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' }, 429);
      }
      const tokenResponse = await issueBearerToken(username, body.password);
      const tokenClaims = verifyBearerHeader(`Bearer ${tokenResponse.token}`);
      removeExpiredSessions();
      const sessionId = crypto.randomBytes(32).toString('base64url');
      const createdAtMs = Date.now();
      db.prepare('INSERT INTO sessions(id, user_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
        .run(hashSessionId(sessionId), tokenClaims.user.id, createdAtMs + tokenResponse.expiresIn * 1000, new Date(createdAtMs).toISOString(), createdAtMs);
      clearLoginFailures(username, forwardedFor);
      c.header('Set-Cookie', sessionCookie(sessionId, c.req.url));
      c.header('Cache-Control', 'no-store');
      return c.json({ authenticated: true, displayName: tokenClaims.user.displayName, user: { id: tokenClaims.user.id, username: tokenClaims.user.username, displayName: tokenClaims.user.displayName, role: tokenClaims.user.role } }, 200);
    } catch (err) {
      if (err instanceof AuthConfigError) {
        return c.json({ error: err.message }, 503);
      }
      if (err instanceof AuthUnauthorizedError) {
        recordFailedAuthAttempt(body.username.trim(), c.req.header('x-forwarded-for'));
        return c.json({ error: err.message }, 401);
      }
      return c.json({ error: 'Unexpected authentication error.' }, 500);
    }
  },
);

app.post('/api/auth/logout', (c) => {
  if (!isLocalUiRequest(c.req.header('origin'), c.req.header('x-apiman-client'))) {
    return c.json({ error: 'Logout is available only from the local apiman UI.' }, 403);
  }

  const sessionId = readSessionId(c.req.header('cookie'));
  if (sessionId) db.prepare('DELETE FROM sessions WHERE id = ?').run(hashSessionId(sessionId));
  c.header('Set-Cookie', sessionCookie('', c.req.url) + '; Max-Age=0');
  c.header('Cache-Control', 'no-store');
  return c.json({ authenticated: false });
});

app.route('/api', createDataApi());

const port = Number(process.env.PORT) || 3001;
const hostname = process.env.HOST || '127.0.0.1';

console.log(`Server listening on http://${hostname}:${port}`);

const server = serve({
  fetch: app.fetch,
  port,
  hostname,
});

let shuttingDown = false;
function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(sessionPruner);
  server.close(() => closeDatabase());
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
