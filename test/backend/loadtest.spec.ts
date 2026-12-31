import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Load Test API (v7)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('LOADTEST-01: enforces feature access, caps, mock blocking (literal & env-resolved), single-flight 409, NDJSON streaming, ownership 404, and no history', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userAName = `lta${stamp}`;
    const userBName = `ltb${stamp}`;
    const password = 'loadtest-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'LoadTest A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'LoadTest B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    let hitCount = 0;
    const targetServer = http.createServer((req, res) => {
      hitCount += 1;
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

      // Default enabled for new users.
      const catRes = await request.get('/api/loadtest/catalog', { headers: headersA });
      expect(catRes.status()).toBe(200);
      const cat = (await catRes.json()) as {
        maxVus: number;
        maxDurationSec: number;
        maxRequests: number;
        minDelayMs: number;
      };
      expect(cat.maxVus).toBeGreaterThanOrEqual(1);
      expect(cat.maxDurationSec).toBeGreaterThanOrEqual(5);

      const wsA = ((await (await request.get('/api/workspaces', { headers: headersA })).json()) as Array<{ id: string }>)[0]!.id;

      // Create a live mock for userA so we can assert hitCount remains 0 when blocked.
      const mockCreate = await request.post('/api/mocks', {
        headers: headersA,
        data: { name: 'blocked-lt', method: 'GET', statusCode: 200, headers: [], body: '{"ok":true}', delayMs: 0, isActive: true },
      });
      expect(mockCreate.status()).toBe(201);
      const mockItem = (await mockCreate.json()) as { id: string; path: string };

      const rOk = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'LT OK', method: 'GET', url: `${baseUrl}/ping`, headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };
      const rVar = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'LT Var', method: 'GET', url: '{{ltTarget}}/ok', headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };
      const rMockLiteral = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'LT Mock Literal', method: 'GET', url: `http://127.0.0.1:3097${mockItem.path}`, headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };
      const rMockEnv = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'LT Mock Env', method: 'GET', url: '{{mockPath}}', headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };

      const envRes = await request.post('/api/environments', { headers: headersA, data: { name: 'LT Env' } });
      const envId = (await envRes.json()).id as string;
      await request.put(`/api/environments/${envId}/variables`, {
        headers: headersA,
        data: {
          variables: [
            { key: 'ltTarget', value: baseUrl, isSecret: false, enabled: true },
            { key: 'mockPath', value: `http://127.0.0.1:3097${mockItem.path}`, isSecret: false, enabled: true },
          ],
        },
      });

      // Validation 400s.
      expect((await request.post('/api/loadtest/execute', { headers: headersA, data: { requestIds: [], virtualUsers: 1, durationSec: 1 } })).status()).toBe(400);
      expect((await request.post('/api/loadtest/execute', { headers: headersA, data: { requestIds: [rOk.id], virtualUsers: cat.maxVus + 1, durationSec: 1 } })).status()).toBe(400);
      expect((await request.post('/api/loadtest/execute', { headers: headersA, data: { requestIds: [rOk.id], virtualUsers: 1, durationSec: cat.maxDurationSec + 1 } })).status()).toBe(400);

      // Missing env var blocks run.
      hitCount = 0;
      expect((await request.post('/api/loadtest/execute', { headers: headersA, data: { requestIds: [rVar.id], environmentId: null, virtualUsers: 1, durationSec: 1 } })).status()).toBe(400);
      expect(hitCount).toBe(0);

      // Cross-user 404.
      expect((await request.post('/api/loadtest/execute', { headers: headersB, data: { requestIds: [rOk.id], virtualUsers: 1, durationSec: 1 } })).status()).toBe(404);

      // Literal /api/mock/* target blocked with 400.
      const mockLitRes = await request.post('/api/loadtest/execute', {
        headers: headersA,
        data: { requestIds: [rOk.id, rMockLiteral.id], environmentId: envId, virtualUsers: 1, durationSec: 1 },
      });
      expect(mockLitRes.status()).toBe(400);
      const mockLitBody = (await mockLitRes.json()) as { error: string; blockedMocks: unknown[] };
      expect(mockLitBody.error).toContain('/api/mock/*');
      expect(mockLitBody.blockedMocks).toHaveLength(1);
      expect(hitCount).toBe(0);

      // Env-substituted /api/mock/* target blocked with 400.
      const mockEnvRes = await request.post('/api/loadtest/execute', {
        headers: headersA,
        data: { requestIds: [rMockEnv.id], environmentId: envId, virtualUsers: 1, durationSec: 1 },
      });
      expect(mockEnvRes.status()).toBe(400);
      expect((await mockEnvRes.json()).error).toContain('/api/mock/*');

      const mocksAfter = (await (await request.get('/api/mocks', { headers: headersA })).json()) as { items: Array<{ id: string; hitCount: number }> };
      expect(mocksAfter.items.find((m) => m.id === mockItem.id)?.hitCount).toBe(0);

      // Bounded parallel run streams NDJSON start -> tick -> summary.
      hitCount = 0;
      const runPromise = request.post('/api/loadtest/execute', {
        headers: headersA,
        data: { requestIds: [rOk.id, rVar.id], environmentId: envId, virtualUsers: 2, durationSec: 2, delayMs: Math.max(cat.minDelayMs, 100) },
      });
      // Give the first request a moment to acquire the single-flight lock, then attempt a second run.
      await new Promise((r) => setTimeout(r, 150));
      const conflictRes = await request.post('/api/loadtest/execute', {
        headers: headersA,
        data: { requestIds: [rOk.id], environmentId: envId, virtualUsers: 1, durationSec: 1 },
      });
      expect(conflictRes.status()).toBe(409);

      const runRes = await runPromise;
      expect(runRes.status()).toBe(200);
      expect(runRes.headers()['content-type']).toContain('application/x-ndjson');
      const lines = (await runRes.text())
        .trim()
        .split('\n')
        .map(
          (line) =>
            JSON.parse(line) as {
              type: string;
              totalRequests?: number;
              succeeded?: number;
              targets?: Array<{ requestId: string; name: string; method: string; url: string }>;
              latency?: { p95: number };
            },
        );
      expect(lines[0]?.type).toBe('start');
      expect(lines.some((l) => l.type === 'tick')).toBe(true);
      const summary = lines[lines.length - 1];
      expect(summary?.type).toBe('summary');
      expect(summary?.targets).toEqual([
        { requestId: rOk.id, name: 'LT OK', method: 'GET', url: `${baseUrl}/ping` },
        { requestId: rVar.id, name: 'LT Var', method: 'GET', url: `${baseUrl}/ok` },
      ]);
      expect(summary?.totalRequests).toBeGreaterThan(0);
      expect(summary?.succeeded).toBe(summary?.totalRequests);
      expect(hitCount).toBe(summary?.totalRequests);

      // No Workbench history recorded.
      const histA = (await (await request.get('/api/history', { headers: headersA })).json()) as unknown[];
      expect(histA).toHaveLength(0);

      // Audit event logged.
      const auditRes = await request.get('/api/admin/audit?action=loadtest.executed&limit=10', { headers: adminHeaders });
      const audit = (await auditRes.json()) as { items: Array<{ actorUserId: string | null; action: string }> };
      expect(audit.items.some((i) => i.actorUserId === userAId && i.action === 'loadtest.executed')).toBe(true);

      // Revoking loadtest returns 403.
      await request.put(`/api/admin/users/${userBId}/features`, {
        headers: adminHeaders,
        data: { features: ['workbench'] },
      });
      const noLoadTestToken = await getTokenFor(request, userBName, password);
      expect((await request.get('/api/loadtest/catalog', { headers: { Authorization: `Bearer ${noLoadTestToken}` } })).status()).toBe(403);
    } finally {
      await new Promise<void>((resolve) => targetServer.close(() => resolve()));
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
