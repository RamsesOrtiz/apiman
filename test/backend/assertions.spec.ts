import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Declarative Assertions API (v8 Wave 2)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('ASSERT-01: validates CRUD, enforces cap & cross-user 404, fails Runner & Load Test on assertion mismatch', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userAName = `asa${stamp}`;
    const userBName = `asb${stamp}`;
    const password = 'assertion-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Assert A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Assert B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    const targetServer = http.createServer((_req, res) => {
      // Intentionally returns HTTP 200 with { ok: false } to prove assertions catch semantic failures!
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, reason: 'business-error' }));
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
      const reqA = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'Semantic Fail', method: 'GET', url: `${baseUrl}/check`, headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };

      // Cross-user 404.
      expect((await request.get(`/api/requests/${reqA.id}/assertions`, { headers: headersB })).status()).toBe(404);
      expect((await request.put(`/api/requests/${reqA.id}/assertions`, { headers: headersB, data: { assertions: [] } })).status()).toBe(404);

      // Validation: missing property for jsonPath -> 400.
      expect(
        (await request.put(`/api/requests/${reqA.id}/assertions`, {
          headers: headersA,
          data: { assertions: [{ target: 'jsonPath', operator: 'eq', expected: 'true' }] },
        })).status(),
      ).toBe(400);

      // Cap: 21 assertions -> 400.
      const tooMany = Array.from({ length: 21 }, () => ({ target: 'status', operator: 'eq', expected: '200' }));
      expect((await request.put(`/api/requests/${reqA.id}/assertions`, { headers: headersA, data: { assertions: tooMany } })).status()).toBe(400);

      // Save assertions: status == 200 (PASS) and $.ok == true (FAIL on { ok: false }).
      const saveRes = await request.put(`/api/requests/${reqA.id}/assertions`, {
        headers: headersA,
        data: {
          assertions: [
            { target: 'status', operator: 'eq', expected: '200', enabled: true },
            { target: 'jsonPath', property: '$.ok', operator: 'eq', expected: 'true', enabled: true },
          ],
        },
      });
      expect(saveRes.status()).toBe(200);
      const saved = (await saveRes.json()) as { items: Array<{ target: string }> };
      expect(saved.items).toHaveLength(2);

      // Runner marks HTTP 200 response as FAILED because $.ok == true failed.
      const runRes = await request.post('/api/runner/execute', {
        headers: headersA,
        data: { requestIds: [reqA.id], stopOnError: true },
      });
      expect(runRes.status()).toBe(200);
      const runPayload = (await runRes.json()) as {
        failed: number;
        succeeded: number;
        results: Array<{ outcome: string; assertions: Array<{ passed: boolean; message: string }> }>;
      };
      expect(runPayload.failed).toBe(1);
      expect(runPayload.succeeded).toBe(0);
      expect(runPayload.results[0]?.outcome).toBe('failed');
      expect(runPayload.results[0]?.assertions[0]?.passed).toBe(true);
      expect(runPayload.results[0]?.assertions[1]?.passed).toBe(false);

      // Load Test counts assertion failures inside `failed`.
      const ltRes = await request.post('/api/loadtest/execute', {
        headers: headersA,
        data: { requestIds: [reqA.id], virtualUsers: 1, durationSec: 1, delayMs: 100 },
      });
      expect(ltRes.status()).toBe(200);
      const lines = (await ltRes.text()).trim().split('\n').map((l) => JSON.parse(l) as { type: string; totalRequests?: number; failed?: number; succeeded?: number });
      const summary = lines[lines.length - 1]!;
      expect(summary.totalRequests).toBeGreaterThan(0);
      expect(summary.failed).toBe(summary.totalRequests);
      expect(summary.succeeded).toBe(0);
    } finally {
      await new Promise<void>((resolve) => targetServer.close(() => resolve()));
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
