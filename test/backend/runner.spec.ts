import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Runner API (v5)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('RUNNER-01: enforces feature access, max limit, missing-variable blocking, stopOnError, duplicate order, ownership 404, and no history recording', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userAName = `runa${stamp}`;
    const userBName = `runb${stamp}`;
    const password = 'runner-test-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Runner A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Runner B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    const hits: string[] = [];
    const targetServer = http.createServer((req, res) => {
      hits.push(req.url ?? '/');
      if (req.url === '/fail') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, path: req.url }));
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
    const addr = targetServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Could not bind target server.');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const tokenA = await getTokenFor(request, userAName, password);
      const tokenB = await getTokenFor(request, userBName, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };

      const wsA = ((await (await request.get('/api/workspaces', { headers: headersA })).json()) as Array<{ id: string }>)[0]!.id;

      // Save requests: one ok, one with {{host}} variable, one failing 500.
      const rOk = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'OK Step', method: 'GET', url: `${baseUrl}/ok`, headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };
      const rVar = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'Var Step', method: 'GET', url: '{{runnerBase}}/var', headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };
      const rFail = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'Fail Step', method: 'GET', url: `${baseUrl}/fail`, headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };

      const envRes = await request.post('/api/environments', { headers: headersA, data: { name: 'Runner Env' } });
      const envId = (await envRes.json()).id as string;
      await request.put(`/api/environments/${envId}/variables`, {
        headers: headersA,
        data: { variables: [{ key: 'runnerBase', value: baseUrl, isSecret: false, enabled: true }] },
      });

      // Empty queue -> 400.
      expect((await request.post('/api/runner/execute', { headers: headersA, data: { requestIds: [] } })).status()).toBe(400);

      // Exceeds default max (10) -> 400.
      const tooMany = Array.from({ length: 11 }, () => rOk.id);
      expect((await request.post('/api/runner/execute', { headers: headersA, data: { requestIds: tooMany } })).status()).toBe(400);

      // Cross-user requestId & environmentId -> 404.
      expect((await request.post('/api/runner/execute', { headers: headersB, data: { requestIds: [rOk.id] } })).status()).toBe(404);
      expect((await request.post('/api/runner/execute', { headers: headersB, data: { requestIds: [], environmentId: envId } })).status()).toBe(400);

      // Missing variable blocks ENTIRE run (zero hits).
      hits.length = 0;
      const missingRes = await request.post('/api/runner/execute', {
        headers: headersA,
        data: { requestIds: [rOk.id, rVar.id], environmentId: null },
      });
      expect(missingRes.status()).toBe(400);
      expect(hits).toHaveLength(0);

      // Duplicate IDs execute sequentially with selected env.
      hits.length = 0;
      const okRun = await request.post('/api/runner/execute', {
        headers: headersA,
        data: { requestIds: [rOk.id, rVar.id, rOk.id], environmentId: envId, stopOnError: true },
      });
      expect(okRun.status()).toBe(200);
      const okPayload = (await okRun.json()) as { succeeded: number; failed: number; skipped: number; results: Array<{ outcome: string }> };
      expect(okPayload.succeeded).toBe(3);
      expect(okPayload.failed).toBe(0);
      expect(hits).toEqual(['/ok', '/var', '/ok']);

      // stopOnError: true stops after failure and marks remaining skipped.
      hits.length = 0;
      const stopRun = await request.post('/api/runner/execute', {
        headers: headersA,
        data: { requestIds: [rFail.id, rOk.id], environmentId: envId, stopOnError: true },
      });
      expect(stopRun.status()).toBe(200);
      const stopPayload = (await stopRun.json()) as { succeeded: number; failed: number; skipped: number; results: Array<{ outcome: string }> };
      expect(stopPayload.failed).toBe(1);
      expect(stopPayload.skipped).toBe(1);
      expect(hits).toEqual(['/fail']);

      // stopOnError: false executes all.
      hits.length = 0;
      const contRun = await request.post('/api/runner/execute', {
        headers: headersA,
        data: { requestIds: [rFail.id, rOk.id], environmentId: envId, stopOnError: false },
      });
      expect(contRun.status()).toBe(200);
      const contPayload = (await contRun.json()) as { succeeded: number; failed: number; skipped: number };
      expect(contPayload.failed).toBe(1);
      expect(contPayload.succeeded).toBe(1);
      expect(hits).toEqual(['/fail', '/ok']);

      // No Workbench history recorded.
      const histA = (await (await request.get('/api/history', { headers: headersA })).json()) as unknown[];
      expect(histA).toHaveLength(0);

      // Config reports iteration/delay/total limits.
      const cfgRes = await request.get('/api/runner/config', { headers: headersA });
      expect(cfgRes.status()).toBe(200);
      const cfg = (await cfgRes.json()) as {
        maxRequests: number;
        maxIterations: number;
        maxDelayMs: number;
        maxTotalExecutions: number;
      };
      expect(cfg.maxIterations).toBeGreaterThanOrEqual(1);
      expect(cfg.maxDelayMs).toBeGreaterThanOrEqual(0);
      expect(cfg.maxTotalExecutions).toBeGreaterThanOrEqual(cfg.maxRequests);

      // Invalid iterations / delay / total execution cap -> 400.
      expect(
        (await request.post('/api/runner/execute', { headers: headersA, data: { requestIds: [rOk.id], iterations: 0 } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/runner/execute', { headers: headersA, data: { requestIds: [rOk.id], iterations: cfg.maxIterations + 1 } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/runner/execute', { headers: headersA, data: { requestIds: [rOk.id], delayMs: -1 } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/runner/execute', { headers: headersA, data: { requestIds: [rOk.id], delayMs: cfg.maxDelayMs + 1 } })).status(),
      ).toBe(400);
      const capRequests = Array.from({ length: Math.min(cfg.maxRequests, 6) }, () => rOk.id);
      const overTotalIterations = Math.min(cfg.maxIterations, Math.floor(cfg.maxTotalExecutions / capRequests.length) + 1);
      if (capRequests.length * overTotalIterations > cfg.maxTotalExecutions) {
        expect(
          (
            await request.post('/api/runner/execute', {
              headers: headersA,
              data: { requestIds: capRequests, iterations: overTotalIterations },
            })
          ).status(),
        ).toBe(400);
      }

      // Multi-iteration run executes in order with post-response delay.
      hits.length = 0;
      const iterStarted = Date.now();
      const iterRun = await request.post('/api/runner/execute', {
        headers: headersA,
        data: { requestIds: [rOk.id, rVar.id], environmentId: envId, iterations: 2, delayMs: 80, stopOnError: true },
      });
      const iterElapsed = Date.now() - iterStarted;
      expect(iterRun.status()).toBe(200);
      const iterPayload = (await iterRun.json()) as {
        iterations: number;
        delayMs: number;
        totalDelayMs: number;
        totalElapsedMs: number;
        total: number;
        succeeded: number;
        results: Array<{ iteration: number; outcome: string }>;
      };
      expect(iterPayload.iterations).toBe(2);
      expect(iterPayload.delayMs).toBe(80);
      expect(iterPayload.total).toBe(4);
      expect(iterPayload.succeeded).toBe(4);
      expect(iterPayload.results.map((r) => r.iteration)).toEqual([1, 1, 2, 2]);
      expect(hits).toEqual(['/ok', '/var', '/ok', '/var']);
      // 3 delays between 4 executions (3 * 80ms = 240ms, allow slight timer jitter).
      expect(iterPayload.totalDelayMs).toBeGreaterThanOrEqual(200);
      expect(iterPayload.totalElapsedMs).toBeGreaterThanOrEqual(iterPayload.totalDelayMs);
      expect(iterElapsed).toBeGreaterThanOrEqual(200);

      // Aborting during a long post-response delay exits promptly.
      const abortCtrl = new AbortController();
      const abortStart = Date.now();
      const abortTimer = setTimeout(() => abortCtrl.abort(), 150);
      const apiBase = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3097';
      await expect(
        fetch(`${apiBase}/api/runner/execute`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ requestIds: [rOk.id, rOk.id], iterations: 1, delayMs: 5000 }),
          signal: abortCtrl.signal,
        }),
      ).rejects.toThrow();
      clearTimeout(abortTimer);
      expect(Date.now() - abortStart).toBeLessThan(1500);

      // Audit event logged.
      const auditRes = await request.get('/api/admin/audit?action=runner.executed&limit=10', { headers: adminHeaders });
      const audit = (await auditRes.json()) as { items: Array<{ actorUserId: string | null; action: string }> };
      expect(audit.items.some((i) => i.actorUserId === userAId && i.action === 'runner.executed')).toBe(true);

      // Runner-only user can access /api/runner/catalog, gets 403 on /api/execute & /api/workspaces.
      await request.put(`/api/admin/users/${userAId}/features`, {
        headers: adminHeaders,
        data: { features: ['runner'] },
      });
      const runnerOnlyToken = await getTokenFor(request, userAName, password);
      const runnerOnlyHeaders = { Authorization: `Bearer ${runnerOnlyToken}` };
      expect((await request.get('/api/runner/catalog', { headers: runnerOnlyHeaders })).status()).toBe(200);
      expect((await request.get('/api/workspaces', { headers: runnerOnlyHeaders })).status()).toBe(403);
      expect((await request.post('/api/execute', { headers: runnerOnlyHeaders, data: { method: 'GET', url: 'https://example.com' } })).status()).toBe(403);

      // Revoking runner returns 403.
      await request.put(`/api/admin/users/${userBId}/features`, {
        headers: adminHeaders,
        data: { features: ['workbench'] },
      });
      const noRunnerToken = await getTokenFor(request, userBName, password);
      expect((await request.get('/api/runner/config', { headers: { Authorization: `Bearer ${noRunnerToken}` } })).status()).toBe(403);
    } finally {
      await new Promise<void>((resolve) => targetServer.close(() => resolve()));
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
