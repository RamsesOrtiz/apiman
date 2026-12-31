import process from 'node:process';
import crypto from 'node:crypto';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { evaluateAssertions, loadAssertionsForRequest, type AssertionResult } from './assertions.js';
import {
  AuthConfigError,
  AuthUnauthorizedError,
  assertTokenSecretConfigured,
  authenticateCredentials,
  issueBearerToken,
  tokenTtlSeconds,
  verifyBearerHeader,
  initializeUsers,
  getSystemUser,
  getUserByUsername,
  writeAudit,
} from './auth.js';
import {
  MAX_REQUEST_BODY_BYTES,
  ProxyAbortedError,
  ProxyUpstreamError,
  ProxyValidationError,
  executeProxyRequest,
} from './proxy.js';
import type { ExecuteRequest, TokenRequest } from './types.js';
import { db, closeDatabase } from './db.js';
import { applyMigrations } from './migrations.js';
import { createDataApi } from './data-api.js';
import { getFeatureOrder, getUserFeatures, userHasFeature } from './features.js';
import { handlePublicMockRequest } from './routes/mocks.js';
import { startMonitorScheduler } from './monitors-scheduler.js';
import { historyLimit } from './routes/shared.js';
import {
  checkLoginThrottle,
  clearLoginFailures,
  pruneLoginAttempts,
  recordLoginFailure,
} from './rate-limit.js';
import { encryptAuthConfig, substituteRequestPayload, validateAuthConfig } from './auth-config.js';
import {
  ALLOWED_UI_ORIGINS,
  SESSION_COOKIE,
  deleteSession,
  hashSessionId,
  isLocalUiRequest,
  readSessionId,
  resolveActiveSession,
} from './session.js';

// paths.ts loads .env at import time before reading APIMAN_DB_PATH / APIMAN_USERS_FILE.
await applyMigrations();
await initializeUsers();

interface AppVariables {
  /** Authenticated user for `/api/execute`, resolved once by its auth middleware. */
  executeUserId: string;
  /** True when `/api/execute` was authenticated through the local UI session cookie. */
  executeViaUiSession: boolean;
}

const app = new Hono<{ Variables: AppVariables }>();

function sessionCookie(value: string, requestUrl: string): string {
  const secure = new URL(requestUrl).protocol === 'https:' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/api${secure}`;
}

function removeExpiredSessions(): void {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('DELETE FROM audit_events WHERE created_at < ?').run(new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString());
  db.prepare('DELETE FROM public_request_attempts WHERE window_start <= ?').run(Date.now() - PUBLIC_REQUEST_WINDOW_MS);
  pruneLoginAttempts();
}

const PUBLIC_REQUEST_WINDOW_MS = 15 * 60_000;
const PUBLIC_REQUEST_MAX_PER_IP = 5;
const MAX_OPEN_SYSTEM_TICKETS = 20;
const PUBLIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PUBLIC_PHONE_RE = /^[0-9+\-() ]{1,40}$/;
const PUBLIC_USERNAME_RE = /^[A-Za-z0-9._-]+$/;

function resolvePublicClientIp(forwardedForHeader: string | undefined): string {
  const trustProxy = process.env.APIMAN_TRUST_PROXY?.toLowerCase() === 'true';
  if (!trustProxy) return 'local';
  const candidate = forwardedForHeader?.split(',')[0]?.trim();
  return candidate ? candidate.slice(0, 64) : 'local';
}

function consumePublicRequestSlot(ip: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
  const key = `pubreq:${ip}`;
  return db.transaction(() => {
    const row = db
      .prepare('SELECT attempts, window_start AS windowStart FROM public_request_attempts WHERE key = ?')
      .get(key) as { attempts: number; windowStart: number } | undefined;
    const inWindow = row !== undefined && now - row.windowStart < PUBLIC_REQUEST_WINDOW_MS;
    if (inWindow && row.attempts >= PUBLIC_REQUEST_MAX_PER_IP) {
      const retryAfterSeconds = Math.max(1, Math.ceil((row.windowStart + PUBLIC_REQUEST_WINDOW_MS - now) / 1000));
      return { allowed: false, retryAfterSeconds };
    }
    const nextAttempts = inWindow ? row.attempts + 1 : 1;
    const nextWindowStart = inWindow ? row.windowStart : now;
    db.prepare(
      `INSERT INTO public_request_attempts(key, attempts, window_start)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET attempts = excluded.attempts, window_start = excluded.window_start`,
    ).run(key, nextAttempts, nextWindowStart);
    return { allowed: true, retryAfterSeconds: 0 };
  }).immediate();
}

function hasOpenSystemTicketFor(ticketType: 'registration' | 'password_reset', email: string, username: string): boolean {
  const normalizedUser = username.trim().toLowerCase();
  const rows = db
    .prepare(
      `SELECT metadata_json AS metadataJson
       FROM support_tickets
       WHERE ticket_type = ? AND status IN ('open', 'answered')`,
    )
    .all(ticketType) as Array<{ metadataJson: string | null }>;
  for (const row of rows) {
    if (!row.metadataJson) continue;
    try {
      const parsed = JSON.parse(row.metadataJson) as { email?: unknown; username?: unknown };
      if (typeof parsed.email === 'string' && parsed.email.trim().toLowerCase() === email) return true;
      if (typeof parsed.username === 'string' && parsed.username.trim().toLowerCase() === normalizedUser) return true;
    } catch {
      /* ignore malformed metadata */
    }
  }
  return false;
}

removeExpiredSessions();
const sessionPruner = setInterval(removeExpiredSessions, 15 * 60_000);
sessionPruner.unref();

function recordFailedAuthAttempt(username: string, forwardedFor: string | undefined): void {
  recordLoginFailure(username, forwardedFor);
  writeAudit('auth.login_failed', null, getUserByUsername(username)?.id ?? null);
}

function readCredentials(body: unknown): { username: string; password: string } | null {
  if (!body || typeof body !== 'object') return null;
  const { username, password } = body as Partial<TokenRequest>;
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) return null;
  return { username: username.trim(), password };
}

function authErrorResponse(c: Context, err: unknown) {
  if (err instanceof AuthConfigError) return c.json({ error: err.message }, 503);
  if (err instanceof AuthUnauthorizedError) return c.json({ error: err.message }, 401);
  return c.json({ error: 'Unauthorized.' }, 401);
}

async function runThrottledAuth<T>(
  c: Context,
  action: (username: string, password: string) => Promise<T>,
): Promise<Response | { ok: true; username: string; forwardedFor: string | undefined; result: T }> {
  let body: unknown;
  try {
    body = await c.req.json<unknown>();
  } catch {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const credentials = readCredentials(body);
  if (!credentials) return c.json({ error: 'Both username and password are required.' }, 400);

  const { username, password } = credentials;
  const forwardedFor = c.req.header('x-forwarded-for');
  try {
    const throttle = checkLoginThrottle(username, forwardedFor);
    if (!throttle.allowed) {
      c.header('Retry-After', String(throttle.retryAfterSeconds));
      return c.json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' }, 429);
    }
    const result = await action(username, password);
    clearLoginFailures(username, forwardedFor);
    return { ok: true, username, forwardedFor, result };
  } catch (err) {
    if (err instanceof AuthConfigError) {
      return c.json({ error: err.message }, 503);
    }
    if (err instanceof AuthUnauthorizedError) {
      recordFailedAuthAttempt(username, forwardedFor);
      return c.json({ error: err.message }, 401);
    }
    return c.json({ error: 'Unexpected authentication error.' }, 500);
  }
}

function truncateUtf8(input: string, maxBytes: number): { value: string; truncated: boolean } {
  const raw = Buffer.from(input, 'utf8');
  if (raw.length <= maxBytes) return { value: input, truncated: false };
  let end = Math.max(0, maxBytes);
  // Step back past any continuation bytes (10xxxxxx) to avoid splitting a multi-byte character.
  while (end > 0 && (raw[end]! & 0xc0) === 0x80) end -= 1;
  return { value: raw.subarray(0, end).toString('utf8'), truncated: true };
}

let warnedHistoryAuthEncryption = false;

app.use(
  '/api/*',
  cors({
    origin: [...ALLOWED_UI_ORIGINS],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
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
    const auth = await runThrottledAuth(c, issueBearerToken);
    if (auth instanceof Response) return auth;
    c.header('Cache-Control', 'no-store');
    return c.json(auth.result, 200);
  },
);

app.post(
  '/api/execute',
  // Authenticate before reading the (potentially large) body, and resolve the user exactly once.
  async (c, next) => {
    try {
      const authorization = c.req.header('authorization');
      if (authorization) {
        c.set('executeUserId', verifyBearerHeader(authorization).user.id);
        c.set('executeViaUiSession', false);
      } else if (isLocalUiRequest(c.req.header('origin'), c.req.header('x-apiman-client'))) {
        const session = resolveActiveSession(readSessionId(c.req.header('cookie')));
        if (!session) throw new AuthUnauthorizedError('Login session expired. Please sign in again.');
        c.set('executeUserId', session.userId);
        c.set('executeViaUiSession', true);
      } else {
        throw new AuthUnauthorizedError('Missing or invalid Authorization header.');
      }
    } catch (err) {
      return authErrorResponse(c, err);
    }
    if (!userHasFeature(c.get('executeUserId'), 'workbench')) {
      c.header('Cache-Control', 'no-store');
      return c.json({ error: 'Feature access required: workbench.' }, 403);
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

    const userId = c.get('executeUserId');
    try {
      const authCheck = validateAuthConfig(payload.auth);
      if (!authCheck.ok) return c.json({ error: authCheck.reason }, 400);

      const substitutedPayload = substituteRequestPayload({ ...payload, auth: authCheck.auth }, userId);
      const result = await executeProxyRequest(substitutedPayload, c.req.raw.signal);

      let assertions: AssertionResult[] | undefined;
      const rawSavedId = (payload as { savedRequestId?: unknown }).savedRequestId;
      const savedRequestId = typeof rawSavedId === 'string' ? rawSavedId.trim() : '';
      if (savedRequestId) {
        const owned = db
          .prepare('SELECT r.id FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id WHERE r.id=? AND w.owner_user_id=?')
          .get(savedRequestId, userId);
        if (owned) {
          const evaluated = evaluateAssertions(loadAssertionsForRequest(savedRequestId), result);
          if (evaluated.length > 0) assertions = evaluated;
        }
      }
      const responsePayload = assertions ? { ...result, assertions } : result;

      if (c.get('executeViaUiSession')) {
        try {
          const headers = Array.isArray(payload.requestHeaders)
            ? payload.requestHeaders.slice(0, 100).flatMap((header) => header && typeof header.key === 'string' && typeof header.value === 'string' && typeof header.enabled === 'boolean' ? [{ key: header.key, value: header.value, enabled: header.enabled }] : [])
            : Object.entries(payload.headers ?? {}).map(([key, value]) => ({ key, value, enabled: true }));
          const maxBodyBytes = Math.max(0, Number(process.env.APIMAN_HISTORY_MAX_BODY_BYTES) || 1_048_576);
          const { value: savedBody, truncated } = truncateUtf8(result.body, maxBodyBytes);
          const historyId = crypto.randomUUID();
          const requestBody = typeof payload.body === 'string' ? payload.body : '';
          let authEncrypted: string | null = null;
          try {
            authEncrypted = encryptAuthConfig(authCheck.auth);
          } catch {
            authEncrypted = null;
            if (!warnedHistoryAuthEncryption) {
              warnedHistoryAuthEncryption = true;
              console.warn('Request auth was not stored in history because field encryption is not configured. Set APIMAN_DATA_KEY in .env.');
            }
          }
          db.transaction(() => {
            db.prepare(`INSERT INTO request_history(id, user_id, workspace_id, method, url, headers_json, body,
              allow_private_network, auth_encrypted, response_status, response_status_text, response_time_ms, response_size_bytes,
              response_headers_json, response_body, response_body_truncated, created_at)
              VALUES (?, ?, (SELECT id FROM workspaces WHERE owner_user_id=? AND is_default=1 LIMIT 1), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
              .run(historyId, userId, userId, payload.method, payload.url, JSON.stringify(headers), requestBody,
                payload.allowPrivateNetwork ? 1 : 0, authEncrypted, result.status, result.statusText, result.timeMs, result.sizeBytes,
                JSON.stringify(result.headers), savedBody, truncated ? 1 : 0, new Date().toISOString());
            // rowid breaks ties between entries created within the same millisecond.
            db.prepare(`DELETE FROM request_history WHERE user_id=? AND id NOT IN
              (SELECT id FROM request_history WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?)`).run(userId, userId, historyLimit());
          }).immediate();
          return c.json({ ...responsePayload, historyId }, 200);
        } catch (historyError) {
          console.error('Could not record request history:', historyError instanceof Error ? historyError.message : 'unknown error');
        }
      }
      return c.json(responsePayload, 200);
    } catch (err) {
      if (err instanceof ProxyAbortedError) {
        return c.json({ error: err.message }, 400);
      }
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

function getUserTheme(userId: string): 'dark' | 'light' {
  const row = db.prepare('SELECT theme FROM users WHERE id = ?').get(userId) as { theme?: string } | undefined;
  return row?.theme === 'light' ? 'light' : 'dark';
}

app.get('/api/auth/session', (c) => {
  c.header('Cache-Control', 'no-store');
  const session = resolveActiveSession(readSessionId(c.req.header('cookie')));
  if (session) {
    const features = getUserFeatures(session.userId, session.role);
    const theme = getUserTheme(session.userId);
    const featureOrder = getFeatureOrder();
    return c.json({
      authenticated: true,
      displayName: session.displayName,
      user: { id: session.userId, username: session.username, displayName: session.displayName, role: session.role, features, theme },
      featureOrder,
    });
  }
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

    const auth = await runThrottledAuth(c, async (username, password) => {
      assertTokenSecretConfigured();
      return authenticateCredentials(username, password);
    });
    if (auth instanceof Response) return auth;

    const user = auth.result;
    removeExpiredSessions();
    const sessionId = crypto.randomBytes(32).toString('base64url');
    const createdAtMs = Date.now();
    db.prepare('INSERT INTO sessions(id, user_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
      .run(hashSessionId(sessionId), user.id, createdAtMs + tokenTtlSeconds() * 1000, new Date(createdAtMs).toISOString(), createdAtMs);
    const features = getUserFeatures(user.id, user.role);
    const theme = getUserTheme(user.id);
    const featureOrder = getFeatureOrder();
    c.header('Set-Cookie', sessionCookie(sessionId, c.req.url));
    c.header('Cache-Control', 'no-store');
    return c.json({
      authenticated: true,
      displayName: user.displayName,
      user: { id: user.id, username: user.username, displayName: user.displayName, role: user.role, features, theme },
      featureOrder,
    }, 200);
  },
);

app.post('/api/auth/logout', (c) => {
  if (!isLocalUiRequest(c.req.header('origin'), c.req.header('x-apiman-client'))) {
    return c.json({ error: 'Logout is available only from the local apiman UI.' }, 403);
  }

  const sessionId = readSessionId(c.req.header('cookie'));
  if (sessionId) deleteSession(sessionId);
  c.header('Set-Cookie', sessionCookie('', c.req.url) + '; Max-Age=0');
  c.header('Cache-Control', 'no-store');
  return c.json({ authenticated: false });
});

app.post(
  '/api/auth/register-request',
  bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) => c.json({ error: 'Request payload exceeds maximum allowed size.' }, 413),
  }),
  async (c) => {
    c.header('Cache-Control', 'no-store');
    if (!isLocalUiRequest(c.req.header('origin'), c.req.header('x-apiman-client'))) {
      return c.json({ error: 'Registration requests are available only from the local apiman UI.' }, 403);
    }

    const slot = consumePublicRequestSlot(resolvePublicClientIp(c.req.header('x-forwarded-for')));
    if (!slot.allowed) {
      c.header('Retry-After', String(slot.retryAfterSeconds));
      return c.json({ error: 'Too many requests. Try again later.' }, 429);
    }

    let body: unknown;
    try {
      body = await c.req.json<unknown>();
    } catch {
      return c.json({ error: 'Invalid JSON request body.' }, 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return c.json({ error: 'Invalid request body.' }, 400);
    }
    const raw = body as Record<string, unknown>;
    const username = typeof raw.username === 'string' ? raw.username.trim() : '';
    const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
    const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
    const rawPhone = typeof raw.phone === 'string' ? raw.phone.trim() : '';

    if (username.length < 1 || username.length > 64 || !PUBLIC_USERNAME_RE.test(username)) {
      return c.json({ error: 'Username must be 1–64 letters, digits, dots, underscores, or hyphens.' }, 400);
    }
    if (displayName.length < 1 || displayName.length > 80) {
      return c.json({ error: 'Display name must be between 1 and 80 characters.' }, 400);
    }
    if (!email || email.length > 254 || !PUBLIC_EMAIL_RE.test(email)) {
      return c.json({ error: 'A valid email address is required.' }, 400);
    }
    if (rawPhone && !PUBLIC_PHONE_RE.test(rawPhone)) {
      return c.json({ error: 'Phone number contains invalid characters (max 40 chars).' }, 400);
    }
    const phone = rawPhone || null;

    const systemUser = getSystemUser();
    const now = new Date().toISOString();
    const ticketId = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    const metadata = { username, displayName, email, phone };
    const messageBody = [
      'New account registration request submitted from the sign-in screen.',
      `Username: ${username}`,
      `Display Name: ${displayName}`,
      `Email: ${email}`,
      `Phone: ${phone ?? 'Not provided'}`,
    ].join('\n');

    const result = db.transaction(() => {
      const openSystemCount = (
        db.prepare("SELECT COUNT(*) AS count FROM support_tickets WHERE ticket_type != 'support' AND status IN ('open', 'answered')").get() as { count: number }
      ).count;
      if (openSystemCount >= MAX_OPEN_SYSTEM_TICKETS) {
        return { ok: false as const, status: 429 as const, error: 'Too many pending requests. Please try again later.' };
      }
      if (hasOpenSystemTicketFor('registration', email, username)) {
        return { ok: false as const, status: 409 as const, error: 'A registration request for this username or email is already pending.' };
      }
      if (db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE OR LOWER(email) = ?').get(username, email)) {
        return { ok: false as const, status: 409 as const, error: 'An account with this username or email already exists.' };
      }

      db.prepare(
        `INSERT INTO support_tickets (
          id, owner_user_id, ticket_type, metadata_json, title, status, status_message,
          message_count, last_actor_role, closed_at, closed_by_user_id, deleted_at, deleted_by_user_id,
          created_at, updated_at
        ) VALUES (?, ?, 'registration', ?, ?, 'open', NULL, 1, 'system', NULL, NULL, NULL, NULL, ?, ?)`,
      ).run(ticketId, systemUser?.id ?? null, JSON.stringify(metadata), `Registration request: ${username}`, now, now);

      db.prepare(
        `INSERT INTO ticket_messages (id, ticket_id, author_user_id, author_role, author_display_name, body, created_at)
         VALUES (?, ?, ?, 'system', ?, ?, ?)`,
      ).run(messageId, ticketId, systemUser?.id ?? null, systemUser?.displayName ?? 'System', messageBody, now);

      writeAudit('auth.register_requested', systemUser?.id ?? null, null, { ticketId, ticketType: 'registration' });
      return { ok: true as const };
    }).immediate();

    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }

    return c.json({ ok: true, message: 'Your registration request has been submitted for administrator review.' }, 202);
  },
);

app.post(
  '/api/auth/forgot-password',
  bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) => c.json({ error: 'Request payload exceeds maximum allowed size.' }, 413),
  }),
  async (c) => {
    c.header('Cache-Control', 'no-store');
    if (!isLocalUiRequest(c.req.header('origin'), c.req.header('x-apiman-client'))) {
      return c.json({ error: 'Password reset requests are available only from the local apiman UI.' }, 403);
    }

    const slot = consumePublicRequestSlot(resolvePublicClientIp(c.req.header('x-forwarded-for')));
    if (!slot.allowed) {
      c.header('Retry-After', String(slot.retryAfterSeconds));
      return c.json({ error: 'Too many requests. Try again later.' }, 429);
    }

    let body: unknown;
    try {
      body = await c.req.json<unknown>();
    } catch {
      return c.json({ error: 'Invalid JSON request body.' }, 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return c.json({ error: 'Invalid request body.' }, 400);
    }
    const raw = body as Record<string, unknown>;
    const username = typeof raw.username === 'string' ? raw.username.trim() : '';
    const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';

    if (username.length < 1 || username.length > 64 || !PUBLIC_USERNAME_RE.test(username)) {
      return c.json({ error: 'Username must be 1–64 letters, digits, dots, underscores, or hyphens.' }, 400);
    }
    if (!email || email.length > 254 || !PUBLIC_EMAIL_RE.test(email)) {
      return c.json({ error: 'A valid email address is required.' }, 400);
    }

    const systemUser = getSystemUser();
    const matched = db
      .prepare('SELECT id, username, display_name AS displayName, email FROM users WHERE username = ? COLLATE NOCASE AND LOWER(email) = ? AND is_system = 0')
      .get(username, email) as { id: string; username: string; displayName: string; email: string } | undefined;

    if (!matched) {
      return c.json({ error: 'No account found matching this username and email.' }, 409);
    }

    const now = new Date().toISOString();
    const ticketId = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    const metadata = {
      username: matched.username,
      displayName: matched.displayName,
      email,
      userId: matched.id,
    };
    const messageBody = [
      'Password reset request submitted from the sign-in screen.',
      `Username: ${metadata.username}`,
      `Email: ${email}`,
      'Account match: verified.',
    ].join('\n');

    const result = db.transaction(() => {
      const openSystemCount = (
        db.prepare("SELECT COUNT(*) AS count FROM support_tickets WHERE ticket_type != 'support' AND status IN ('open', 'answered')").get() as { count: number }
      ).count;
      if (openSystemCount >= MAX_OPEN_SYSTEM_TICKETS) {
        return { ok: false as const, status: 429 as const, error: 'Too many pending requests. Please try again later.' };
      }
      if (hasOpenSystemTicketFor('password_reset', email, username)) {
        return { ok: false as const, status: 409 as const, error: 'A password reset request for this username or email is already pending.' };
      }

      db.prepare(
        `INSERT INTO support_tickets (
          id, owner_user_id, ticket_type, metadata_json, title, status, status_message,
          message_count, last_actor_role, closed_at, closed_by_user_id, deleted_at, deleted_by_user_id,
          created_at, updated_at
        ) VALUES (?, ?, 'password_reset', ?, ?, 'open', NULL, 1, 'system', NULL, NULL, NULL, NULL, ?, ?)`,
      ).run(ticketId, systemUser?.id ?? null, JSON.stringify(metadata), `Password reset: ${metadata.username}`, now, now);

      db.prepare(
        `INSERT INTO ticket_messages (id, ticket_id, author_user_id, author_role, author_display_name, body, created_at)
         VALUES (?, ?, ?, 'system', ?, ?, ?)`,
      ).run(messageId, ticketId, systemUser?.id ?? null, systemUser?.displayName ?? 'System', messageBody, now);

      writeAudit('auth.password_reset_requested', systemUser?.id ?? null, null, { ticketId, ticketType: 'password_reset' });
      return { ok: true as const };
    }).immediate();

    if (!result.ok) {
      return c.json({ error: result.error }, result.status);
    }

    return c.json({ ok: true, message: 'If the account exists, an administrator has been notified.' }, 202);
  },
);

app.all('/api/mock/:username/:method/:name', handlePublicMockRequest);

app.route('/api', createDataApi());

const port = Number(process.env.PORT) || 3001;
const hostname = process.env.HOST || '127.0.0.1';

console.log(`Server listening on http://${hostname}:${port}`);

const server = serve({
  fetch: app.fetch,
  port,
  hostname,
});

const stopMonitorScheduler = startMonitorScheduler();

let shuttingDown = false;
function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(sessionPruner);
  stopMonitorScheduler();
  server.close(() => closeDatabase());
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
