import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { stream } from 'hono/streaming';
import { writeAudit } from '../auth.js';
import {
  applyEnvironmentToPayload,
  decryptAuthConfig,
  extractTemplateVariables,
  findMissingVariables,
  loadEnvironmentMap,
} from '../auth-config.js';
import { db } from '../db.js';
import { requireFeature } from '../features.js';
import { ProxyAbortedError, executeProxyRequest } from '../proxy.js';
import type { ExecuteRequest, HttpMethod, ProxyAuthConfig } from '../types.js';
import {
  apiError,
  isPlainObject,
  loadtestDefaultDurationSec,
  loadtestDefaultVus,
  loadtestMaxDurationSec,
  loadtestMaxRequests,
  loadtestMaxVus,
  loadtestMinDelayMs,
  parseBody,
  type KV,
} from './shared.js';

interface SavedRow {
  id: string;
  collectionId: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  headersJson: string;
  body: string;
  allowPrivateNetwork: number;
  authEncrypted: string | null;
  sortOrder: number;
}

interface BucketStats {
  second: number;
  requests: number;
  succeeded: number;
  failed: number;
  errors: number;
  avgMs: number;
  p95Ms: number;
  rps: number;
}

const MAX_LATENCY_SAMPLES = 1000;
const MAX_THINK_DELAY_MS = 5000;
const activeLoadTests = new Set<string>();

function parseHeaders(headersJson: string): KV[] {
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
  } catch {
    /* ignore malformed stored JSON */
  }
  return [];
}

function collectRequestStrings(url: string, headers: KV[], body: string, auth: ProxyAuthConfig): string[] {
  const strings: string[] = [url, body];
  for (const row of headers) {
    if (row.enabled) strings.push(row.key, row.value);
  }
  if (auth.type === 'bearer') strings.push(auth.token);
  else if (auth.type === 'basic') strings.push(auth.username, auth.password);
  else if (auth.type === 'api-key') strings.push(auth.headerName, auth.value);
  return strings;
}

function headersRecordFromKv(headers: KV[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const row of headers) {
    if (row.enabled && row.key.trim()) {
      result[row.key.trim()] = row.value;
    }
  }
  return result;
}

function isMockTargetUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.toLowerCase();
    return pathname === '/api/mock' || pathname.startsWith('/api/mock/');
  } catch {
    // Fallback for template or relative strings before substitution.
    return /\/api\/mock(?:\/|$|\?|#)/i.test(trimmed);
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]! * 100) / 100;
}

function summarizeLatencies(samples: number[]) {
  if (samples.length === 0) {
    return { min: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, value) => acc + value, 0);
  return {
    min: Math.round(sorted[0]! * 100) / 100,
    avg: Math.round((sum / sorted.length) * 100) / 100,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: Math.round(sorted[sorted.length - 1]! * 100) / 100,
  };
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function getLoadTestLimits() {
  return {
    defaultVus: loadtestDefaultVus(),
    maxVus: loadtestMaxVus(),
    defaultDurationSec: loadtestDefaultDurationSec(),
    maxDurationSec: loadtestMaxDurationSec(),
    maxRequests: loadtestMaxRequests(),
    minDelayMs: loadtestMinDelayMs(),
  };
}

export function registerLoadTestRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  const guard = requireFeature('loadtest');
  api.use('/loadtest', guard);
  api.use('/loadtest/*', guard);

  api.get('/loadtest/catalog', (c) => {
    const uid = c.get('userId');
    const workspace = db
      .prepare('SELECT id FROM workspaces WHERE owner_user_id=? ORDER BY is_default DESC, created_at LIMIT 1')
      .get(uid) as { id: string } | undefined;

    const collections = workspace
      ? (db
          .prepare('SELECT id, name, sort_order AS sortOrder FROM collections WHERE workspace_id=? ORDER BY sort_order, name')
          .all(workspace.id) as Array<{ id: string; name: string; sortOrder: number }>)
      : [];

    const requestRows = workspace
      ? (db
          .prepare(
            `SELECT id, collection_id AS collectionId, name, method, url, headers_json AS headersJson,
            body, allow_private_network AS allowPrivateNetwork, auth_encrypted AS authEncrypted, sort_order AS sortOrder
            FROM saved_requests WHERE workspace_id=? ORDER BY sort_order, name`,
          )
          .all(workspace.id) as SavedRow[])
      : [];

    const requests = requestRows.map((row) => {
      const headers = parseHeaders(row.headersJson);
      const { auth } = decryptAuthConfig(row.authEncrypted);
      const requiredVariables = extractTemplateVariables(collectRequestStrings(row.url, headers, row.body, auth));
      return {
        id: row.id,
        collectionId: row.collectionId,
        name: row.name,
        method: row.method,
        url: row.url,
        sortOrder: row.sortOrder,
        requiredVariables,
      };
    });

    const envRows = db
      .prepare('SELECT id, name, is_active AS isActive FROM environments WHERE owner_user_id=? ORDER BY name COLLATE NOCASE')
      .all(uid) as Array<{ id: string; name: string; isActive: number }>;

    const environments = envRows.map((env) => {
      const vars = db
        .prepare('SELECT key FROM environment_variables WHERE environment_id=? AND enabled=1 ORDER BY sort_order, key')
        .all(env.id) as Array<{ key: string }>;
      return {
        id: env.id,
        name: env.name,
        isActive: env.isActive,
        variableKeys: vars.map((v) => v.key),
      };
    });

    return c.json({
      ...getLoadTestLimits(),
      collections,
      requests,
      environments,
    });
  });

  api.post('/loadtest/execute', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const limits = getLoadTestLimits();
    const body = await parseBody(c);

    if (
      !isPlainObject(body) ||
      !Array.isArray(body.requestIds) ||
      !body.requestIds.every((id) => typeof id === 'string' && id.trim().length > 0) ||
      (body.environmentId !== undefined && body.environmentId !== null && typeof body.environmentId !== 'string') ||
      typeof body.virtualUsers !== 'number' ||
      !Number.isInteger(body.virtualUsers) ||
      typeof body.durationSec !== 'number' ||
      !Number.isInteger(body.durationSec) ||
      (body.delayMs !== undefined && (typeof body.delayMs !== 'number' || !Number.isInteger(body.delayMs)))
    ) {
      return apiError(c, 'Invalid load test execute payload.');
    }

    const requestIds = body.requestIds.map((id) => id.trim());
    if (requestIds.length === 0) {
      return apiError(c, 'Select at least one request to load test.');
    }
    if (requestIds.length > limits.maxRequests) {
      return apiError(c, `Load Test limit exceeded: maximum ${limits.maxRequests} requests per run.`);
    }

    const virtualUsers = body.virtualUsers;
    if (virtualUsers < 1 || virtualUsers > limits.maxVus) {
      return apiError(c, `Virtual users must be between 1 and ${limits.maxVus}.`);
    }

    const durationSec = body.durationSec;
    if (durationSec < 1 || durationSec > limits.maxDurationSec) {
      return apiError(c, `Duration must be between 1 and ${limits.maxDurationSec} seconds.`);
    }

    const delayMs = body.delayMs ?? limits.minDelayMs;
    if (delayMs < limits.minDelayMs || delayMs > MAX_THINK_DELAY_MS) {
      return apiError(c, `Think delay must be between ${limits.minDelayMs} and ${MAX_THINK_DELAY_MS} ms.`);
    }

    const environmentId = typeof body.environmentId === 'string' && body.environmentId.trim() ? body.environmentId.trim() : null;
    if (environmentId) {
      const envRow = db
        .prepare('SELECT id FROM environments WHERE id=? AND owner_user_id=?')
        .get(environmentId, uid) as { id: string } | undefined;
      if (!envRow) return apiError(c, 'Environment not found.', 404);
    }

    const uniqueIds = [...new Set(requestIds)];
    const loadedById = new Map<string, { row: SavedRow; headers: KV[]; auth: ProxyAuthConfig; authDecryptError: boolean }>();
    for (const id of uniqueIds) {
      const row = db
        .prepare(
          `SELECT r.id, r.collection_id AS collectionId, r.name, r.method, r.url, r.headers_json AS headersJson,
          r.body, r.allow_private_network AS allowPrivateNetwork, r.auth_encrypted AS authEncrypted, r.sort_order AS sortOrder
          FROM saved_requests r JOIN workspaces w ON w.id=r.workspace_id
          WHERE r.id=? AND w.owner_user_id=?`,
        )
        .get(id, uid) as SavedRow | undefined;
      if (!row) return apiError(c, 'Saved request not found.', 404);
      const decoded = decryptAuthConfig(row.authEncrypted);
      loadedById.set(id, {
        row,
        headers: parseHeaders(row.headersJson),
        auth: decoded.auth,
        authDecryptError: Boolean(decoded.authDecryptError),
      });
    }

    const envMap = loadEnvironmentMap(uid, environmentId);
    const availableKeys = new Set(envMap.keys());

    // Pre-flight 1: missing environment variables block the entire run.
    const missingEntries: Array<{ index: number; requestId: string; name: string; variables: string[] }> = [];
    for (let index = 0; index < requestIds.length; index += 1) {
      const id = requestIds[index]!;
      const loaded = loadedById.get(id)!;
      const missing = findMissingVariables(
        collectRequestStrings(loaded.row.url, loaded.headers, loaded.row.body, loaded.auth),
        availableKeys,
      );
      if (missing.length > 0) {
        missingEntries.push({ index, requestId: id, name: loaded.row.name, variables: missing });
      }
    }
    if (missingEntries.length > 0) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        {
          error: 'Load Test blocked: one or more requests reference missing environment variables.',
          missingVariables: missingEntries,
        },
        400,
      );
    }

    // Prepare resolved payloads and Pre-flight 2: block local /api/mock/* targets.
    const targets: Array<{ requestId: string; name: string; payload: ExecuteRequest; authDecryptError: boolean }> = [];
    const blockedMocks: Array<{ index: number; requestId: string; name: string }> = [];
    for (let index = 0; index < requestIds.length; index += 1) {
      const id = requestIds[index]!;
      const loaded = loadedById.get(id)!;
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
        blockedMocks.push({ index, requestId: id, name: loaded.row.name });
      }
      targets.push({ requestId: id, name: loaded.row.name, payload, authDecryptError: loaded.authDecryptError });
    }
    if (blockedMocks.length > 0) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        {
          error: 'Load Test cannot target local API Mock endpoints (/api/mock/*).',
          blockedMocks,
        },
        400,
      );
    }

    // Single-flight guard per user.
    if (activeLoadTests.has(uid)) {
      return apiError(c, 'A load test is already running for your account. Wait for it to finish or stop it first.', 409);
    }
    activeLoadTests.add(uid);

    const runId = crypto.randomUUID();
    const startedMs = Date.now();
    const startedAt = new Date(startedMs).toISOString();
    const deadlineMs = startedMs + durationSec * 1000;

    c.header('Content-Type', 'application/x-ndjson; charset=utf-8');
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');

    return stream(c, async (writer) => {
      const controller = new AbortController();
      const onClientAbort = () => controller.abort();
      c.req.raw.signal.addEventListener('abort', onClientAbort, { once: true });
      writer.onAbort(() => controller.abort());

      let totalRequests = 0;
      let succeeded = 0;
      let failed = 0;
      let errorCount = 0;
      const samples: number[] = [];
      let sampleSeen = 0;

      // Per-second live bucket accumulators.
      let bucketRequests = 0;
      let bucketSucceeded = 0;
      let bucketFailed = 0;
      let bucketErrors = 0;
      let bucketLatencies: number[] = [];
      const buckets: BucketStats[] = [];
      let nextSecond = 1;

      const writeEvent = async (event: Record<string, unknown>) => {
        if (c.req.raw.signal.aborted) return;
        try {
          await writer.write(`${JSON.stringify(event)}\n`);
        } catch {
          controller.abort();
        }
      };

      const flushBucket = async (second: number) => {
        const sorted = [...bucketLatencies].sort((a, b) => a - b);
        const sum = sorted.reduce((acc, v) => acc + v, 0);
        const stats: BucketStats = {
          second,
          requests: bucketRequests,
          succeeded: bucketSucceeded,
          failed: bucketFailed,
          errors: bucketErrors,
          avgMs: sorted.length > 0 ? Math.round((sum / sorted.length) * 100) / 100 : 0,
          p95Ms: percentile(sorted, 95),
          rps: bucketRequests,
        };
        buckets.push(stats);
        bucketRequests = 0;
        bucketSucceeded = 0;
        bucketFailed = 0;
        bucketErrors = 0;
        bucketLatencies = [];
        await writeEvent({ type: 'tick', ...stats });
      };

      try {
        await writeEvent({
          type: 'start',
          runId,
          startedAt,
          virtualUsers,
          durationSec,
          delayMs,
          totalTargets: targets.length,
        });

        const ticker = setInterval(() => {
          if (controller.signal.aborted) return;
          if (nextSecond <= durationSec) {
            const sec = nextSecond;
            nextSecond += 1;
            void flushBucket(sec);
          }
        }, 1000);

        const recordSample = (timeMs: number) => {
          sampleSeen += 1;
          if (samples.length < MAX_LATENCY_SAMPLES) {
            samples.push(timeMs);
          } else {
            // Bounded reservoir sampling so percentiles stay representative without unbounded RAM.
            const replaceIdx = Math.floor(Math.random() * sampleSeen);
            if (replaceIdx < MAX_LATENCY_SAMPLES) samples[replaceIdx] = timeMs;
          }
        };

        const runWorker = async (vuIndex: number) => {
          let cursor = vuIndex % targets.length;
          while (!controller.signal.aborted && Date.now() < deadlineMs) {
            const target = targets[cursor]!;
            cursor = (cursor + 1) % targets.length;
            if (target.authDecryptError) {
              totalRequests += 1;
              errorCount += 1;
              bucketRequests += 1;
              bucketErrors += 1;
            } else {
              const reqStarted = Date.now();
              try {
                const res = await executeProxyRequest(target.payload, controller.signal);
                const elapsed = res.timeMs || Math.max(0, Date.now() - reqStarted);
                totalRequests += 1;
                bucketRequests += 1;
                bucketLatencies.push(elapsed);
                recordSample(elapsed);
                if (res.status >= 400) {
                  failed += 1;
                  bucketFailed += 1;
                } else {
                  succeeded += 1;
                  bucketSucceeded += 1;
                }
              } catch (err) {
                if (err instanceof ProxyAbortedError || controller.signal.aborted) break;
                const elapsed = Math.max(0, Date.now() - reqStarted);
                totalRequests += 1;
                errorCount += 1;
                bucketRequests += 1;
                bucketErrors += 1;
                bucketLatencies.push(elapsed);
                recordSample(elapsed);
              }
            }

            if (controller.signal.aborted || Date.now() >= deadlineMs) break;
            const remainingMs = deadlineMs - Date.now();
            const sleepMs = Math.min(delayMs, Math.max(0, remainingMs));
            if (sleepMs > 0) {
              const ok = await sleepWithSignal(sleepMs, controller.signal);
              if (!ok) break;
            }
          }
        };

        try {
          await Promise.all(Array.from({ length: virtualUsers }, (_, idx) => runWorker(idx)));
        } finally {
          clearInterval(ticker);
        }

        // Flush any remaining in-flight metrics from the final partial second.
        if (bucketRequests > 0) {
          await flushBucket(nextSecond);
        }

        const finishedMs = Date.now();
        const finishedAt = new Date(finishedMs).toISOString();
        const durationMs = Math.max(1, finishedMs - startedMs);
        const rps = Math.round((totalRequests / (durationMs / 1000)) * 100) / 100;
        const cancelled = controller.signal.aborted;

        writeAudit('loadtest.executed', uid, uid, {
          runId,
          environmentId,
          virtualUsers,
          durationSec,
          durationMs,
          delayMs,
          totalRequests,
          succeeded,
          failed,
          errorCount,
          cancelled,
        });

        await writeEvent({
          type: 'summary',
          runId,
          startedAt,
          finishedAt,
          durationMs,
          cancelled,
          virtualUsers,
          durationSec,
          delayMs,
          targets: targets.map((t) => ({
            requestId: t.requestId,
            name: t.name,
            method: t.payload.method,
            url: t.payload.url,
          })),
          totalRequests,
          succeeded,
          failed,
          errorCount,
          rps,
          latency: summarizeLatencies(samples),
          buckets,
        });
      } finally {
        c.req.raw.signal.removeEventListener('abort', onClientAbort);
        activeLoadTests.delete(uid);
      }
    });
  });
}
