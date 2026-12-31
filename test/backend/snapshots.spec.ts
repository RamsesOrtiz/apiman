import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Response Snapshots API (v8 Wave 3)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('SNAP-01: supports CRUD, sensitive header redaction, 10-snapshot cap, cross-user 404, and metadata-only audit', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userAName = `sna${stamp}`;
    const userBName = `snb${stamp}`;
    const password = 'snapshot-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Snap A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Snap B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    try {
      const tokenA = await getTokenFor(request, userAName, password);
      const tokenB = await getTokenFor(request, userBName, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };

      const wsA = ((await (await request.get('/api/workspaces', { headers: headersA })).json()) as Array<{ id: string }>)[0]!.id;
      const reqA = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'Snap Target', method: 'GET', url: 'https://example.com/api', headers: [], auth: { type: 'none' }, body: '', allowPrivateNetwork: false },
      })).json()) as { id: string };

      // Create snapshot with sensitive headers -> must be redacted.
      const secretHeader = `super-secret-${stamp}`;
      const createRes = await request.post(`/api/requests/${reqA.id}/snapshots`, {
        headers: headersA,
        data: {
          label: 'Baseline v1',
          statusCode: 200,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secretHeader}`, 'Set-Cookie': 'sid=abc' },
          body: '{"ok":true,"version":1}',
        },
      });
      expect(createRes.status()).toBe(201);
      const snap = (await createRes.json()) as { id: string; headers: Record<string, string> };
      expect(snap.headers['Content-Type']).toBe('application/json');
      expect(snap.headers.Authorization).toBe('[REDACTED]');
      expect(snap.headers['Set-Cookie']).toBe('[REDACTED]');

      // Cross-user access -> 404.
      expect((await request.get(`/api/requests/${reqA.id}/snapshots`, { headers: headersB })).status()).toBe(404);
      expect(
        (await request.post(`/api/requests/${reqA.id}/snapshots`, { headers: headersB, data: { label: 'x', statusCode: 200, body: '' } })).status(),
      ).toBe(404);
      expect((await request.delete(`/api/snapshots/${snap.id}`, { headers: headersB })).status()).toBe(404);

      // Fill up to 10 snapshots -> 11th returns 409.
      for (let i = 2; i <= 10; i += 1) {
        const res = await request.post(`/api/requests/${reqA.id}/snapshots`, {
          headers: headersA,
          data: { label: `Baseline v${i}`, statusCode: 200, body: `{"version":${i}}` },
        });
        expect(res.status()).toBe(201);
      }
      expect(
        (await request.post(`/api/requests/${reqA.id}/snapshots`, {
          headers: headersA,
          data: { label: 'Overflow', statusCode: 200, body: '{}' },
        })).status(),
      ).toBe(409);

      // Delete first snapshot -> succeeds.
      expect((await request.delete(`/api/snapshots/${snap.id}`, { headers: headersA })).status()).toBe(200);

      // Audit contains metadata only (no secret header or body).
      const auditText = await (await request.get('/api/admin/audit?action=snapshot.created&limit=20', { headers: adminHeaders })).text();
      expect(auditText).toContain('snapshot.created');
      expect(auditText).not.toContain(secretHeader);
    } finally {
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
