import crypto from 'node:crypto';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { evaluateAssertions, loadAssertionsForRequest } from '../assertions.js';
import { writeAudit } from '../auth.js';
import {
  applyEnvironmentToPayload,
  findMissingVariables,
  loadEnvironmentMap,
  redactAuthConfig,
} from '../auth-config.js';
import { db } from '../db.js';
import { requireFeature } from '../features.js';
import { ProxyAbortedError, ProxyUpstreamError, ProxyValidationError, executeProxyRequest } from '../proxy.js';
import { isSensitiveHeader } from '../security.js';
import {
  collectRequestStrings,
  headersRecordFromKv,
  loadExecutionCatalog,
  loadOwnedSavedRequests,
  sleepWithSignal,
} from './execution-shared.js';
import {
  apiError,
  isPlainObject,
  parseBody,
  runnerMaxDelayMs,
  runnerMaxIterations,
  runnerMaxRequests,
  runnerMaxTotalExecutions,
} from './shared.js';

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
    return c.json({
      ...getRunnerLimits(),
      ...loadExecutionCatalog(uid),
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
    const loadedById = loadOwnedSavedRequests(uid, uniqueIds);
    if (!loadedById) return apiError(c, 'Saved request not found.', 404);
    const assertionsById = new Map(uniqueIds.map((reqId) => [reqId, loadAssertionsForRequest(reqId)]));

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
          const assertionResults = evaluateAssertions(assertionsById.get(id) ?? [], res);
          const assertionFailed = assertionResults.some((a) => !a.passed);
          const isHttpError = res.status >= 400;
          const stepFailed = isHttpError || assertionFailed;
          if (stepFailed) {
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
            outcome: stepFailed ? 'failed' : 'passed',
            ...(assertionResults.length > 0 ? { assertions: assertionResults } : {}),
            ...(assertionFailed && !isHttpError
              ? { error: assertionResults.find((a) => !a.passed)?.message ?? 'Assertion failed.' }
              : {}),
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
