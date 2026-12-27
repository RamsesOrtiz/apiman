import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { evaluateAssertions, loadAssertionsForRequest } from '../assertions.js';
import { writeAudit } from '../auth.js';
import { applyEnvironmentToPayload, loadEnvironmentMap } from '../auth-config.js';
import { db } from '../db.js';
import { requireFeature, userHasFeature } from '../features.js';
import { ProxyUpstreamError, ProxyValidationError, executeProxyRequest } from '../proxy.js';
import { isMockTargetUrl } from './loadtest.js';
import { headersRecordFromKv, loadExecutionCatalog, loadOwnedSavedRequests } from './execution-shared.js';
import {
  apiError,
  isPlainObject,
  isValidName,
  monitorsMaxPerUser,
  monitorsMinIntervalSec,
  parseBody,
} from './shared.js';

const MAX_INTERVAL_SEC = 3600;
const MAX_RUNS_PER_MONITOR = 100;

interface MonitorRow {
  id: string;
  ownerUserId: string;
  savedRequestId: string;
  requestName: string | null;
  requestMethod: string | null;
  requestUrl: string | null;
  environmentId: string | null;
  environmentName: string | null;
  name: string;
  intervalSec: number;
  isActive: number;
  lastStatus: number | null;
  lastTimeMs: number | null;
  lastOutcome: 'passed' | 'failed' | 'error' | null;
  lastCheckedAt: string | null;
  consecutiveFailures: number;
  createdAt: string;
  updatedAt: string;
}

function ownerHasActiveSession(ownerUserId: string): boolean {
  const row = db
    .prepare('SELECT 1 FROM sessions WHERE user_id = ? AND expires_at > ? LIMIT 1')
    .get(ownerUserId, Date.now());
  return Boolean(row);
}

function formatMonitor(row: MonitorRow) {
  return {
    id: row.id,
    savedRequestId: row.savedRequestId,
    requestName: row.requestName ?? 'Deleted request',
    requestMethod: row.requestMethod ?? 'GET',
    requestUrl: row.requestUrl ?? '',
    environmentId: row.environmentId,
    environmentName: row.environmentName,
    name: row.name,
    intervalSec: row.intervalSec,
    isActive: row.isActive === 1,
    lastStatus: row.lastStatus,
    lastTimeMs: row.lastTimeMs,
    lastOutcome: row.lastOutcome,
    lastCheckedAt: row.lastCheckedAt,
    consecutiveFailures: row.consecutiveFailures,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const MONITOR_SELECT_SQL = `SELECT m.id, m.owner_user_id AS ownerUserId,
  m.saved_request_id AS savedRequestId, r.name AS requestName, r.method AS requestMethod, r.url AS requestUrl,
  m.environment_id AS environmentId, e.name AS environmentName,
  m.name, m.interval_sec AS intervalSec, m.is_active AS isActive,
  m.last_status AS lastStatus, m.last_time_ms AS lastTimeMs, m.last_outcome AS lastOutcome,
  m.last_checked_at AS lastCheckedAt, m.consecutive_failures AS consecutiveFailures,
  m.created_at AS createdAt, m.updated_at AS updatedAt
  FROM monitors m
  LEFT JOIN saved_requests r ON r.id = m.saved_request_id
  LEFT JOIN environments e ON e.id = m.environment_id`;

export async function runMonitorCheck(
  monitorId: string,
  options?: { requireActiveSession?: boolean; signal?: AbortSignal },
): Promise<{
  ok: true;
  run: {
    id: string;
    monitorId: string;
    statusCode: number | null;
    timeMs: number;
    outcome: 'passed' | 'failed' | 'error';
    error: string | null;
    checkedAt: string;
  };
} | { ok: false; status: 403 | 404; error: string }> {
  const row = db
    .prepare('SELECT id, owner_user_id AS ownerUserId, saved_request_id AS savedRequestId, environment_id AS environmentId, consecutive_failures AS consecutiveFailures FROM monitors WHERE id = ?')
    .get(monitorId) as { id: string; ownerUserId: string; savedRequestId: string; environmentId: string | null; consecutiveFailures: number } | undefined;
  if (!row) return { ok: false, status: 404, error: 'Monitor not found.' };

  if (!userHasFeature(row.ownerUserId, 'monitors')) {
    return { ok: false, status: 403, error: 'Monitors feature is disabled for this account.' };
  }
  if (options?.requireActiveSession && !ownerHasActiveSession(row.ownerUserId)) {
    return { ok: false, status: 403, error: 'Monitor paused: owner does not have an active session.' };
  }

  const loadedMap = loadOwnedSavedRequests(row.ownerUserId, [row.savedRequestId]);
  const loaded = loadedMap?.get(row.savedRequestId);
  if (!loaded) return { ok: false, status: 404, error: 'Saved request not found.' };

  const checkedAt = new Date().toISOString();
  const runId = crypto.randomUUID();
  let statusCode: number | null = null;
  let timeMs = 0;
  let outcome: 'passed' | 'failed' | 'error' = 'passed';
  let errorMsg: string | null = null;

  if (loaded.authDecryptError) {
    outcome = 'error';
    errorMsg = 'Saved auth credentials could not be decrypted with the current APIMAN_DATA_KEY.';
  } else {
    try {
      const envMap = loadEnvironmentMap(row.ownerUserId, row.environmentId);
      const payload = applyEnvironmentToPayload(
        {
          method: loaded.row.method,
          url: loaded.row.url,
          headers: headersRecordFromKv(loaded.headers),
          body: loaded.row.body,
          auth: loaded.auth,
          allowPrivateNetwork: loaded.row.allowPrivateNetwork === 1,
        },
        envMap,
      );
      if (isMockTargetUrl(loaded.row.url) || isMockTargetUrl(payload.url)) {
        return { ok: false, status: 403, error: 'Monitors cannot target local API Mock endpoints (/api/mock/*).' };
      }
      const res = await executeProxyRequest(payload, options?.signal);
      statusCode = res.status;
      timeMs = res.timeMs;
      const assertionResults = evaluateAssertions(loadAssertionsForRequest(row.savedRequestId), res);
      const firstFail = assertionResults.find((a) => !a.passed);
      if (res.status >= 400 || firstFail) {
        outcome = 'failed';
        if (firstFail) errorMsg = firstFail.message;
      } else {
        outcome = 'passed';
      }
    } catch (err) {
      outcome = 'error';
      errorMsg =
        err instanceof ProxyValidationError || err instanceof ProxyUpstreamError
          ? err.message
          : 'Unexpected proxy error.';
    }
  }

  const nextFailures = outcome === 'passed' ? 0 : row.consecutiveFailures + 1;
  db.transaction(() => {
    db.prepare(
      `INSERT INTO monitor_runs (id, monitor_id, status_code, time_ms, outcome, error, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(runId, monitorId, statusCode, timeMs, outcome, errorMsg, checkedAt);

    db.prepare(
      `DELETE FROM monitor_runs WHERE monitor_id = ? AND id NOT IN (
        SELECT id FROM monitor_runs WHERE monitor_id = ? ORDER BY checked_at DESC, rowid DESC LIMIT ?
      )`,
    ).run(monitorId, monitorId, MAX_RUNS_PER_MONITOR);

    db.prepare(
      `UPDATE monitors
       SET last_status = ?, last_time_ms = ?, last_outcome = ?, last_checked_at = ?,
           consecutive_failures = ?, updated_at = ?
       WHERE id = ?`,
    ).run(statusCode, timeMs, outcome, checkedAt, nextFailures, checkedAt, monitorId);
  }).immediate();

  return {
    ok: true,
    run: { id: runId, monitorId, statusCode, timeMs, outcome, error: errorMsg, checkedAt },
  };
}

export function registerMonitorRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  const guard = requireFeature('monitors');
  api.use('/monitors', guard);
  api.use('/monitors/*', guard);

  api.get('/monitors', (c) => {
    const uid = c.get('userId');
    const rows = db
      .prepare(`${MONITOR_SELECT_SQL} WHERE m.owner_user_id = ? ORDER BY m.created_at DESC`)
      .all(uid) as MonitorRow[];
    const catalog = loadExecutionCatalog(uid);
    return c.json({
      items: rows.map(formatMonitor),
      limit: monitorsMaxPerUser(),
      minIntervalSec: monitorsMinIntervalSec(),
      maxIntervalSec: MAX_INTERVAL_SEC,
      requests: catalog.requests,
      environments: catalog.environments,
    });
  });

  api.post('/monitors', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const limit = monitorsMaxPerUser();
    const minInterval = monitorsMinIntervalSec();
    const body = await parseBody(c);

    if (
      !isPlainObject(body) ||
      !isValidName(body.name, 100) ||
      typeof body.savedRequestId !== 'string' ||
      !body.savedRequestId.trim() ||
      (body.environmentId !== undefined && body.environmentId !== null && typeof body.environmentId !== 'string') ||
      typeof body.intervalSec !== 'number' ||
      !Number.isInteger(body.intervalSec)
    ) {
      return apiError(c, 'Invalid monitor payload.');
    }

    const intervalSec = body.intervalSec;
    if (intervalSec < minInterval || intervalSec > MAX_INTERVAL_SEC) {
      return apiError(c, `Interval must be between ${minInterval} and ${MAX_INTERVAL_SEC} seconds.`);
    }

    const savedRequestId = body.savedRequestId.trim();
    const environmentId = typeof body.environmentId === 'string' && body.environmentId.trim() ? body.environmentId.trim() : null;
    const isActive = body.isActive === false ? 0 : 1;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    const outcome = db.transaction(() => {
      const countRow = db.prepare('SELECT COUNT(*) AS count FROM monitors WHERE owner_user_id = ?').get(uid) as { count: number };
      if (countRow.count >= limit) {
        return { ok: false as const, status: 409 as const, error: `Monitor limit reached (${limit} max per user).` };
      }

      const ownedReq = db
        .prepare('SELECT r.id, r.url FROM saved_requests r JOIN workspaces w ON w.id = r.workspace_id WHERE r.id = ? AND w.owner_user_id = ?')
        .get(savedRequestId, uid) as { id: string; url: string } | undefined;
      if (!ownedReq) return { ok: false as const, status: 404 as const, error: 'Saved request not found.' };

      if (environmentId) {
        const ownedEnv = db
          .prepare('SELECT id FROM environments WHERE id = ? AND owner_user_id = ?')
          .get(environmentId, uid);
        if (!ownedEnv) return { ok: false as const, status: 404 as const, error: 'Environment not found.' };
      }

      const envMap = loadEnvironmentMap(uid, environmentId);
      const resolvedUrl = applyEnvironmentToPayload({ method: 'GET', url: ownedReq.url, headers: {}, body: '' }, envMap).url;
      if (isMockTargetUrl(ownedReq.url) || isMockTargetUrl(resolvedUrl)) {
        return { ok: false as const, status: 400 as const, error: 'Monitors cannot target local API Mock endpoints (/api/mock/*).' };
      }

      db.prepare(
        `INSERT INTO monitors (id, owner_user_id, saved_request_id, environment_id, name, interval_sec, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, uid, savedRequestId, environmentId, (body.name as string).trim(), intervalSec, isActive, now, now);

      writeAudit('monitor.created', uid, uid, { monitorId: id, savedRequestId, intervalSec });
      return { ok: true as const };
    }).immediate();

    if (!outcome.ok) return apiError(c, outcome.error, outcome.status);
    const created = db.prepare(`${MONITOR_SELECT_SQL} WHERE m.id = ?`).get(id) as MonitorRow;
    return c.json(formatMonitor(created), 201);
  });

  api.patch('/monitors/:id', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const minInterval = monitorsMinIntervalSec();
    const existing = db
      .prepare('SELECT id, saved_request_id AS savedRequestId, environment_id AS environmentId FROM monitors WHERE id = ? AND owner_user_id = ?')
      .get(id, uid) as { id: string; savedRequestId: string; environmentId: string | null } | undefined;
    if (!existing) return apiError(c, 'Monitor not found.', 404);

    const body = await parseBody(c);
    if (!isPlainObject(body)) return apiError(c, 'Invalid monitor update payload.');
    if (body.name !== undefined && !isValidName(body.name, 100)) {
      return apiError(c, 'Monitor name must be 1–100 characters.');
    }
    if (
      body.savedRequestId !== undefined &&
      (typeof body.savedRequestId !== 'string' || !body.savedRequestId.trim())
    ) {
      return apiError(c, 'Invalid savedRequestId.');
    }
    if (
      body.environmentId !== undefined &&
      body.environmentId !== null &&
      typeof body.environmentId !== 'string'
    ) {
      return apiError(c, 'Invalid environmentId.');
    }
    if (
      body.intervalSec !== undefined &&
      (typeof body.intervalSec !== 'number' || !Number.isInteger(body.intervalSec) || body.intervalSec < minInterval || body.intervalSec > MAX_INTERVAL_SEC)
    ) {
      return apiError(c, `Interval must be between ${minInterval} and ${MAX_INTERVAL_SEC} seconds.`);
    }
    if (body.isActive !== undefined && typeof body.isActive !== 'boolean') {
      return apiError(c, 'isActive must be a boolean.');
    }

    const nextSavedRequestId = typeof body.savedRequestId === 'string' ? body.savedRequestId.trim() : existing.savedRequestId;
    const nextEnvironmentId =
      body.environmentId === undefined
        ? existing.environmentId
        : body.environmentId === null || !body.environmentId.trim()
          ? null
          : body.environmentId.trim();

    if (body.savedRequestId !== undefined || body.environmentId !== undefined) {
      const ownedReq = db
        .prepare('SELECT r.id, r.url FROM saved_requests r JOIN workspaces w ON w.id = r.workspace_id WHERE r.id = ? AND w.owner_user_id = ?')
        .get(nextSavedRequestId, uid) as { id: string; url: string } | undefined;
      if (!ownedReq) return apiError(c, 'Saved request not found.', 404);
      if (nextEnvironmentId) {
        const ownedEnv = db
          .prepare('SELECT id FROM environments WHERE id = ? AND owner_user_id = ?')
          .get(nextEnvironmentId, uid);
        if (!ownedEnv) return apiError(c, 'Environment not found.', 404);
      }
      const envMap = loadEnvironmentMap(uid, nextEnvironmentId);
      const resolvedUrl = applyEnvironmentToPayload({ method: 'GET', url: ownedReq.url, headers: {}, body: '' }, envMap).url;
      if (isMockTargetUrl(ownedReq.url) || isMockTargetUrl(resolvedUrl)) {
        return apiError(c, 'Monitors cannot target local API Mock endpoints (/api/mock/*).', 400);
      }
    }

    const now = new Date().toISOString();
    if (body.name !== undefined) {
      db.prepare('UPDATE monitors SET name = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run((body.name as string).trim(), now, id, uid);
    }
    if (body.savedRequestId !== undefined) {
      db.prepare('UPDATE monitors SET saved_request_id = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(nextSavedRequestId, now, id, uid);
    }
    if (body.environmentId !== undefined) {
      db.prepare('UPDATE monitors SET environment_id = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(nextEnvironmentId, now, id, uid);
    }
    if (body.intervalSec !== undefined) {
      db.prepare('UPDATE monitors SET interval_sec = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(body.intervalSec, now, id, uid);
    }
    if (body.isActive !== undefined) {
      db.prepare('UPDATE monitors SET is_active = ?, updated_at = ? WHERE id = ? AND owner_user_id = ?').run(body.isActive ? 1 : 0, now, id, uid);
    }

    writeAudit('monitor.updated', uid, uid, { monitorId: id });
    const updated = db.prepare(`${MONITOR_SELECT_SQL} WHERE m.id = ?`).get(id) as MonitorRow;
    return c.json(formatMonitor(updated));
  });

  api.delete('/monitors/:id', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const res = db.prepare('DELETE FROM monitors WHERE id = ? AND owner_user_id = ?').run(id, uid);
    if (!res.changes) return apiError(c, 'Monitor not found.', 404);
    writeAudit('monitor.deleted', uid, uid, { monitorId: id });
    return c.json({ ok: true });
  });

  api.get('/monitors/:id/runs', (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const existing = db.prepare('SELECT id FROM monitors WHERE id = ? AND owner_user_id = ?').get(id, uid);
    if (!existing) return apiError(c, 'Monitor not found.', 404);

    const runs = db
      .prepare(
        `SELECT id, monitor_id AS monitorId, status_code AS statusCode, time_ms AS timeMs,
                outcome, error, checked_at AS checkedAt
         FROM monitor_runs
         WHERE monitor_id = ?
         ORDER BY checked_at DESC, rowid DESC
         LIMIT ?`,
      )
      .all(id, MAX_RUNS_PER_MONITOR);
    return c.json({ items: runs });
  });

  api.post('/monitors/:id/run-now', async (c) => {
    const uid = c.get('userId');
    const id = c.req.param('id');
    const existing = db.prepare('SELECT id FROM monitors WHERE id = ? AND owner_user_id = ?').get(id, uid);
    if (!existing) return apiError(c, 'Monitor not found.', 404);

    const result = await runMonitorCheck(id, { signal: c.req.raw.signal });
    if (!result.ok) return apiError(c, result.error, result.status);
    const updated = db.prepare(`${MONITOR_SELECT_SQL} WHERE m.id = ?`).get(id) as MonitorRow;
    return c.json({ monitor: formatMonitor(updated), run: result.run });
  });
}
