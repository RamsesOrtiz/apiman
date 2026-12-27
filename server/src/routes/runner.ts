import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { writeAudit } from '../auth.js';
import {
  applyEnvironmentToPayload,
  decryptAuthConfig,
  extractTemplateVariables,
  findMissingVariables,
  loadEnvironmentMap,
  redactAuthConfig,
} from '../auth-config.js';
import { db } from '../db.js';
import { requireFeature } from '../features.js';
import { ProxyAbortedError, ProxyUpstreamError, ProxyValidationError, executeProxyRequest } from '../proxy.js';
import { isSensitiveHeader } from '../security.js';
import type { HttpMethod, ProxyAuthConfig } from '../types.js';
import {
  apiError,
  isPlainObject,
  parseBody,
  runnerMaxDelayMs,
  runnerMaxIterations,
  runnerMaxRequests,
  runnerMaxTotalExecutions,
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
  } catch { /* ignore malformed stored JSON */ }
  return [];
}

function collectRequestStrings(url: string, headers: KV[], body: string, auth: ProxyAuthConfig): string[] {
  const strings: string[] = [url, body];
  for (const row of headers) {
    if (row.enabled) {
      strings.push(row.key, row.value);
    }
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

function getRunnerLimits() {
  return {
    maxRequests: runnerMaxRequests(),
    maxIterations: runnerMaxIterations(),
    maxDelayMs: runnerMaxDelayMs(),
    maxTotalExecutions: runnerMaxTotalExecutions(),
  };
}

export function registerRunnerRoutes(api: Hono<{ Variables: { userId: string } }>): void {
  const runnerGuard = requireFeature('runner');
  api.use('/runner', runnerGuard);
  api.use('/runner/*', runnerGuard);

  api.get('/runner/config', (c) => c.json(getRunnerLimits()));

  api.get('/runner/catalog', (c) => {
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
      ...getRunnerLimits(),
      collections,
      requests,
      environments,
    });
  });

  api.post('/runner/execute', bodyLimit({ maxSize: 64 * 1024 }), async (c) => {
    const uid = c.get('userId');
    const limits = getRunnerLimits();
    const { maxRequests, maxIterations, maxDelayMs, maxTotalExecutions } = limits;
    const body = await parseBody(c);
    if (
      !isPlainObject(body) ||
      !Array.isArray(body.requestIds) ||
      !body.requestIds.every((id) => typeof id === 'string' && id.trim().length > 0) ||
      (body.environmentId !== undefined && body.environmentId !== null && typeof body.environmentId !== 'string') ||
      (body.stopOnError !== undefined && typeof body.stopOnError !== 'boolean') ||
      (body.iterations !== undefined && (typeof body.iterations !== 'number' || !Number.isInteger(body.iterations))) ||
      (body.delayMs !== undefined && (typeof body.delayMs !== 'number' || !Number.isInteger(body.delayMs)))
    ) {
      return apiError(c, 'Invalid runner execute payload.');
    }

    const requestIds = body.requestIds.map((id) => id.trim());
    if (requestIds.length === 0) {
      return apiError(c, 'Select at least one request to run.');
    }
    if (requestIds.length > maxRequests) {
      return apiError(c, `Runner limit exceeded: maximum ${maxRequests} requests per run.`);
    }

    const iterations = body.iterations ?? 1;
    if (iterations < 1 || iterations > maxIterations) {
      return apiError(c, `Iterations must be between 1 and ${maxIterations}.`);
    }
    const delayMs = body.delayMs ?? 0;
    if (delayMs < 0 || delayMs > maxDelayMs) {
      return apiError(c, `Base delay must be between 0 and ${maxDelayMs} ms.`);
    }
    const totalExecutions = requestIds.length * iterations;
    if (totalExecutions > maxTotalExecutions) {
      return apiError(
        c,
        `Total execution limit exceeded: ${totalExecutions} requested (${requestIds.length} × ${iterations}), maximum is ${maxTotalExecutions}.`,
      );
    }

    const environmentId = typeof body.environmentId === 'string' && body.environmentId.trim() ? body.environmentId.trim() : null;
    const stopOnError = body.stopOnError !== false;

    let environmentName: string | null = null;
    if (environmentId) {
      const envRow = db
        .prepare('SELECT id, name FROM environments WHERE id=? AND owner_user_id=?')
        .get(environmentId, uid) as { id: string; name: string } | undefined;
      if (!envRow) return apiError(c, 'Environment not found.', 404);
      environmentName = envRow.name;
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

    // Pre-flight check: block the ENTIRE run if ANY queued request has missing {{var}} tokens.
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
          error: 'Run blocked: one or more requests reference missing environment variables.',
          missingVariables: missingEntries,
        },
        400,
      );
    }

    const runId = crypto.randomUUID();
    const runStartedMs = Date.now();
    const startedAt = new Date(runStartedMs).toISOString();
    const results: Array<Record<string, unknown>> = [];
    let succeeded = 0;
    let failed = 0;
    let skipped = 0;
    let totalDelayMs = 0;
    let halted = false;
    let globalIndex = 0;

    for (let iteration = 1; iteration <= iterations; iteration += 1) {
      for (let stepIndex = 0; stepIndex < requestIds.length; stepIndex += 1) {
        const index = globalIndex;
        globalIndex += 1;
        const id = requestIds[stepIndex]!;
        const { row, headers, auth, authDecryptError } = loadedById.get(id)!;
        const customApiKeyHeader = auth.type === 'api-key' ? auth.headerName.trim().toLowerCase() : '';
        const redactHeaderMap = (map: Record<string, string>) =>
          Object.fromEntries(
            Object.entries(map).map(([k, v]) => [
              k,
              isSensitiveHeader(k) || (customApiKeyHeader && k.trim().toLowerCase() === customApiKeyHeader)
                ? '[REDACTED]'
                : v,
            ]),
          );

        const rawReqHeaders = headersRecordFromKv(headers);
        if (halted) {
          skipped += 1;
          results.push({
            index,
            iteration,
            requestId: id,
            name: row.name,
            method: row.method,
            url: row.url,
            outcome: 'skipped',
            error: 'Skipped because a previous request failed.',
            request: { headers: rawReqHeaders, auth: redactAuthConfig(auth), body: row.body, allowPrivateNetwork: row.allowPrivateNetwork === 1 },
          });
          continue;
        }

        if (authDecryptError) {
          failed += 1;
          results.push({
            index,
            iteration,
            requestId: id,
            name: row.name,
            method: row.method,
            url: row.url,
            outcome: 'error',
            error: 'Saved auth credentials could not be decrypted with the current APIMAN_DATA_KEY.',
            request: { headers: rawReqHeaders, auth: redactAuthConfig(auth), body: row.body, allowPrivateNetwork: row.allowPrivateNetwork === 1 },
          });
          if (stopOnError) halted = true;
          continue;
        }

        const payload = applyEnvironmentToPayload(
          {
            method: row.method,
            url: row.url,
            headers: rawReqHeaders,
            body: row.body,
            auth,
            allowPrivateNetwork: row.allowPrivateNetwork === 1,
          },
          envMap,
        );

        try {
          const res = await executeProxyRequest(payload, c.req.raw.signal);
          const isHttpError = res.status >= 400;
          if (isHttpError) {
            failed += 1;
            if (stopOnError) halted = true;
          } else {
            succeeded += 1;
          }
          results.push({
            index,
            iteration,
            requestId: id,
            name: row.name,
            method: row.method,
            url: payload.url,
            outcome: isHttpError ? 'failed' : 'passed',
            request: {
              headers: payload.headers ?? {},
              headersRedacted: redactHeaderMap(payload.headers ?? {}),
              auth: redactAuthConfig(auth),
              body: payload.body ?? '',
              allowPrivateNetwork: payload.allowPrivateNetwork === true,
            },
            response: {
              status: res.status,
              statusText: res.statusText,
              timeMs: res.timeMs,
              sizeBytes: res.sizeBytes,
              headers: res.headers,
              headersRedacted: redactHeaderMap(res.headers),
              body: res.body,
            },
          });
        } catch (err) {
          failed += 1;
          const message =
            err instanceof ProxyAbortedError
              ? 'Run cancelled by client.'
              : err instanceof ProxyValidationError || err instanceof ProxyUpstreamError
                ? err.message
                : 'Unexpected proxy error.';
          results.push({
            index,
            iteration,
            requestId: id,
            name: row.name,
            method: row.method,
            url: payload.url,
            outcome: 'error',
            error: message,
            request: {
              headers: payload.headers ?? {},
              headersRedacted: redactHeaderMap(payload.headers ?? {}),
              auth: redactAuthConfig(auth),
              body: payload.body ?? '',
              allowPrivateNetwork: payload.allowPrivateNetwork === true,
            },
          });
          if (stopOnError || err instanceof ProxyAbortedError) halted = true;
        }

        // Wait post-response delay before the next request/iteration when not halted or finished.
        if (delayMs > 0 && !halted && index < totalExecutions - 1) {
          const delayStartedAt = Date.now();
          const completed = await sleepWithSignal(delayMs, c.req.raw.signal);
          totalDelayMs += Date.now() - delayStartedAt;
          if (!completed) halted = true;
        }
      }
    }

    const finishedMs = Date.now();
    const finishedAt = new Date(finishedMs).toISOString();
    const totalElapsedMs = Math.max(0, finishedMs - runStartedMs);
    writeAudit('runner.executed', uid, uid, {
      runId,
      environmentId,
      total: totalExecutions,
      iterations,
      delayMs,
      totalElapsedMs,
      succeeded,
      failed,
      skipped,
      stopOnError,
    });

    c.header('Cache-Control', 'no-store');
    return c.json({
      runId,
      startedAt,
      finishedAt,
      totalElapsedMs,
      environmentId,
      environmentName,
      maxRequests,
      maxIterations,
      maxDelayMs,
      maxTotalExecutions,
      iterations,
      delayMs,
      totalDelayMs,
      stopOnError,
      total: totalExecutions,
      succeeded,
      failed,
      skipped,
      results,
    });
  });
}
