import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { verifyBearerHeader, writeAudit } from './auth.js';
import { db } from './db.js';
import { requireFeature } from './features.js';
import { hashPassword, verifyPassword } from './passwords.js';
import {
  checkPasswordChangeThrottle,
  clearPasswordChangeFailures,
  recordPasswordChangeFailure,
} from './rate-limit.js';
import {
  ALLOWED_UI_ORIGINS,
  LOCAL_UI_CLIENT_HEADER,
  hashSessionId,
  readSessionId,
  resolveActiveSession,
} from './session.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerDocsRoutes } from './routes/docs.js';
import { registerEnvironmentRoutes } from './routes/environments.js';
import { registerHistoryRoutes } from './routes/history.js';
import { registerLoadTestRoutes } from './routes/loadtest.js';
import { registerMockRoutes } from './routes/mocks.js';
import { registerMonitorRoutes } from './routes/monitors.js';
import { registerRunnerRoutes } from './routes/runner.js';
import { registerSavedRoutes } from './routes/saved.js';
import { registerSnapshotRoutes } from './routes/snapshots.js';
import { registerSoapRoutes } from './routes/soap.js';
import { registerTicketRoutes } from './routes/tickets.js';
import { apiError, isPlainObject, parseBody, type ApiContext } from './routes/shared.js';

const origins = new Set(ALLOWED_UI_ORIGINS);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const DEFAULT_DATA_BODY_LIMIT = 256 * 1024;
const LARGE_BODY_ROUTE_PATTERNS: readonly RegExp[] = [
  /^\/api\/workspaces\/[^/]+\/import$/,
  /^\/api\/workspaces\/[^/]+\/requests$/,
  /^\/api\/requests\/[^/]+$/,
  /^\/api\/requests\/[^/]+\/snapshots$/,
  /^\/api\/soap\/execute$/,
  /^\/api\/soap\/saved$/,
  /^\/api\/soap\/saved\/[^/]+$/,
  /^\/api\/soap\/saved\/[^/]+\/snapshots$/,
  /^\/api\/mocks$/,
  /^\/api\/mocks\/[^/]+$/,
];
const defaultBodyLimit = bodyLimit({
  maxSize: DEFAULT_DATA_BODY_LIMIT,
  onError: (c) => apiError(c, 'Request payload exceeds maximum allowed size.', 413),
});

function resolveUserId(c: ApiContext): string | undefined {
  const authorization = c.req.header('authorization');
  if (authorization) {
    try {
      return verifyBearerHeader(authorization).user.id;
    } catch {
      return undefined;
    }
  }
  if (c.req.header('x-apiman-client') !== LOCAL_UI_CLIENT_HEADER) return undefined;
  return resolveActiveSession(readSessionId(c.req.header('cookie')))?.userId;
}

export function createDataApi(): Hono<{ Variables: { userId: string } }> {
  const api = new Hono<{ Variables: { userId: string } }>();

  api.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    const mutating = MUTATING_METHODS.has(c.req.method);
    const cookieAuth = !c.req.header('authorization');
    if (
      cookieAuth &&
      (c.req.header('x-apiman-client') !== LOCAL_UI_CLIENT_HEADER || (mutating && !origins.has(c.req.header('origin') ?? '')))
    ) {
      return apiError(c, 'Local UI origin check failed.', 403);
    }
    const id = resolveUserId(c);
    if (!id) return apiError(c, 'Authentication required.', 401);
    c.set('userId', id);
    await next();
  });

  api.use('*', async (c, next) => {
    if (!MUTATING_METHODS.has(c.req.method)) return next();
    const path = c.req.path;
    if (LARGE_BODY_ROUTE_PATTERNS.some((pattern) => pattern.test(path))) return next();
    return defaultBodyLimit(c, next);
  });

  api.post('/account/password', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const throttle = checkPasswordChangeThrottle(uid);
    if (!throttle.allowed) {
      c.header('Retry-After', String(throttle.retryAfterSeconds));
      return apiError(c, 'Too many password change attempts. Try again later.', 429);
    }
    const account = db.prepare('SELECT id, password_hash AS passwordHash FROM users WHERE id = ?').get(uid) as
      | { id: string; passwordHash: string }
      | undefined;
    if (!account) return apiError(c, 'User not found.', 404);
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      typeof body.currentPassword !== 'string' ||
      !body.currentPassword ||
      typeof body.newPassword !== 'string' ||
      body.newPassword.length < 8 ||
      body.newPassword.length > 256
    ) {
      return apiError(c, 'Current password is required and new password must be 8–256 characters.');
    }
    if (body.newPassword === body.currentPassword) {
      return apiError(c, 'New password must be different from the current password.');
    }
    const currentOk = await verifyPassword(body.currentPassword, account.passwordHash);
    if (!currentOk) {
      recordPasswordChangeFailure(uid);
      return apiError(c, 'Current password is incorrect.', 401);
    }
    clearPasswordChangeFailures(uid);

    const rawCookieSession = !c.req.header('authorization') ? readSessionId(c.req.header('cookie')) : undefined;
    const currentSessionHash = rawCookieSession ? hashSessionId(rawCookieSession) : null;
    const nextHash = await hashPassword(body.newPassword);

    db.transaction(() => {
      db.prepare('UPDATE users SET password_hash=?, auth_version=auth_version+1, updated_at=? WHERE id=?').run(
        nextHash,
        new Date().toISOString(),
        uid,
      );
      if (currentSessionHash) {
        db.prepare('DELETE FROM sessions WHERE user_id=? AND id!=?').run(uid, currentSessionHash);
      } else {
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(uid);
      }
      writeAudit('user.password_changed', uid, uid);
    }).immediate();

    return c.json({ ok: true });
  });

  api.patch('/account/theme', bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const body = await parseBody(c);
    if (!isPlainObject(body) || (body.theme !== 'dark' && body.theme !== 'light')) {
      return apiError(c, "Theme must be 'dark' or 'light'.");
    }
    const theme = body.theme;
    db.prepare('UPDATE users SET theme = ?, updated_at = ? WHERE id = ?').run(
      theme,
      new Date().toISOString(),
      uid,
    );
    return c.json({ theme });
  });

  registerAdminRoutes(api);
  registerTicketRoutes(api);
  const workbenchGuard = requireFeature('workbench');
  for (const path of [
    '/workspaces',
    '/workspaces/*',
    '/collections',
    '/collections/*',
    '/requests',
    '/requests/*',
    '/snapshots',
    '/snapshots/*',
    '/history',
    '/history/*',
    '/environments',
    '/environments/*',
  ]) {
    api.use(path, workbenchGuard);
  }
  registerSavedRoutes(api);
  registerSnapshotRoutes(api);
  registerSoapRoutes(api);
  registerDocsRoutes(api);
  registerHistoryRoutes(api);
  registerEnvironmentRoutes(api);
  registerRunnerRoutes(api);
  registerLoadTestRoutes(api);
  registerMonitorRoutes(api);
  registerMockRoutes(api);

  return api;
}
