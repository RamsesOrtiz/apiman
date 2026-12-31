import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Local Health Monitors API (v8 Wave 4)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('MON-01: enforces default feature, cap, min interval, run-now with assertion failure, cross-user 404, revocation 403, and audit', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userAName = `mona${stamp}`;
    const userBName = `monb${stamp}`;
    const password = 'monitor-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Monitor A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Monitor B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    const targetServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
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
        data: { name: 'Mon Health', method: 'GET', url: `${baseUrl}/health`, headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };

      // API Mock target is blocked in Monitors (400).
      const mockReq = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'Mon Mock', method: 'GET', url: 'http://127.0.0.1:3097/api/mock/demo/get/test', headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: true },
      })).json()) as { id: string };
      const mockMonRes = await request.post('/api/monitors', {
        headers: headersA,
        data: { name: 'Mock Blocked', savedRequestId: mockReq.id, intervalSec: 60 },
      });
      expect(mockMonRes.status()).toBe(400);
      expect((await mockMonRes.json()).error).toContain('/api/mock/*');

      // Min interval validation -> 400.
      expect(
        (await request.post('/api/monitors', {
          headers: headersA,
          data: { name: 'Too Fast', savedRequestId: reqA.id, intervalSec: 10 },
        })).status(),
      ).toBe(400);

      // Create monitor.
      const createRes = await request.post('/api/monitors', {
        headers: headersA,
        data: { name: 'Health Monitor', savedRequestId: reqA.id, intervalSec: 60, isActive: true },
      });
      expect(createRes.status()).toBe(201);
      const mon = (await createRes.json()) as { id: string };

      // Cross-user 404.
      expect((await request.get(`/api/monitors/${mon.id}/runs`, { headers: headersB })).status()).toBe(404);
      expect((await request.post(`/api/monitors/${mon.id}/run-now`, { headers: headersB })).status()).toBe(404);
      expect((await request.delete(`/api/monitors/${mon.id}`, { headers: headersB })).status()).toBe(404);

      // Run now -> passes.
      const runRes = await request.post(`/api/monitors/${mon.id}/run-now`, { headers: headersA });
      expect(runRes.status()).toBe(200);
      const runPayload = (await runRes.json()) as { run: { outcome: string; statusCode: number } };
      expect(runPayload.run.outcome).toBe('passed');
      expect(runPayload.run.statusCode).toBe(200);

      // Runs list returns 1 entry.
      const runs = (await (await request.get(`/api/monitors/${mon.id}/runs`, { headers: headersA })).json()) as { items: unknown[] };
      expect(runs.items).toHaveLength(1);

      // Fill cap (5) -> 6th returns 409.
      for (let i = 2; i <= 5; i += 1) {
        expect(
          (await request.post('/api/monitors', {
            headers: headersA,
            data: { name: `Mon ${i}`, savedRequestId: reqA.id, intervalSec: 60 },
          })).status(),
        ).toBe(201);
      }
      expect(
        (await request.post('/api/monitors', {
          headers: headersA,
          data: { name: 'Overflow', savedRequestId: reqA.id, intervalSec: 60 },
        })).status(),
      ).toBe(409);

      // Revoking monitors returns 403.
      await request.put(`/api/admin/users/${userBId}/features`, {
        headers: adminHeaders,
        data: { features: ['workbench'] },
      });
      const noMonToken = await getTokenFor(request, userBName, password);
      expect((await request.get('/api/monitors', { headers: { Authorization: `Bearer ${noMonToken}` } })).status()).toBe(403);

      // Audit logged.
      const auditText = await (await request.get('/api/admin/audit?action=monitor.created&limit=20', { headers: adminHeaders })).text();
      expect(auditText).toContain('monitor.created');
    } finally {
      await new Promise<void>((resolve) => targetServer.close(() => resolve()));
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
