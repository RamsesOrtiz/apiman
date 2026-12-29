import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Feature Access API (Wave 4)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('FEAT-01: enforces admin-only catalog/updates, blocks self/admin edits, revokes stale tokens, and returns 403 on gated workbench routes', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const username = `feat${stamp}`;
    const password = 'feat-test-password-123';

    const createRes = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username, displayName: 'Feature Test User', password, role: 'user' },
    });
    expect(createRes.status()).toBe(201);
    const createdUser = (await createRes.json()) as { id: string; features: string[] };
    expect(createdUser.features).toEqual(['workbench', 'compare', 'webtoken', 'runner', 'mocks', 'loadtest', 'monitors', 'soap', 'docs']);

    try {
      const oldUserToken = await getTokenFor(request, username, password);
      const oldUserHeaders = { Authorization: `Bearer ${oldUserToken}` };

      // Feature catalog is admin-only.
      expect((await request.get('/api/admin/features', { headers: oldUserHeaders })).status()).toBe(403);
      const catalogRes = await request.get('/api/admin/features', { headers: adminHeaders });
      expect(catalogRes.status()).toBe(200);
      const catalog = (await catalogRes.json()) as Array<{ key: string }>;
      expect(catalog.map((f) => f.key)).toEqual(['workbench', 'compare', 'webtoken', 'runner', 'mocks', 'loadtest', 'monitors', 'soap', 'docs']);

      // Non-admin cannot update feature access.
      expect(
        (await request.put(`/api/admin/users/${createdUser.id}/features`, { headers: oldUserHeaders, data: { features: ['compare'] } })).status(),
      ).toBe(403);

      // Admin cannot modify own feature access (409).
      const usersList = (await (await request.get('/api/admin/users', { headers: adminHeaders })).json()) as Array<{ id: string; role: string; username: string }>;
      const adminRow = usersList.find((u) => u.role === 'admin')!;
      expect(
        (await request.put(`/api/admin/users/${adminRow.id}/features`, { headers: adminHeaders, data: { features: ['compare'] } })).status(),
      ).toBe(409);

      // Unknown user -> 404, unknown feature key -> 400.
      expect(
        (await request.put('/api/admin/users/nonexistent-id/features', { headers: adminHeaders, data: { features: ['compare'] } })).status(),
      ).toBe(404);
      expect(
        (await request.put(`/api/admin/users/${createdUser.id}/features`, { headers: adminHeaders, data: { features: ['not-a-feature'] } })).status(),
      ).toBe(400);

      // Revoke workbench -> stale bearer token immediately invalidated (401).
      const updateRes = await request.put(`/api/admin/users/${createdUser.id}/features`, {
        headers: adminHeaders,
        data: { features: ['compare', 'webtoken', 'runner', 'mocks', 'loadtest', 'monitors', 'soap', 'docs'] },
      });
      expect(updateRes.status()).toBe(200);
      const updated = (await updateRes.json()) as { features: string[]; revoked: string[] };
      expect(updated.features).toEqual(['compare', 'webtoken', 'runner', 'mocks', 'loadtest', 'monitors', 'soap', 'docs']);
      expect(updated.revoked).toEqual(['workbench']);

      expect((await request.get('/api/workspaces', { headers: oldUserHeaders })).status()).toBe(401);

      // Re-authenticated user without workbench gets 403 on workbench routes and /api/execute.
      const newToken = await getTokenFor(request, username, password);
      const newHeaders = { Authorization: `Bearer ${newToken}` };
      expect((await request.get('/api/workspaces', { headers: newHeaders })).status()).toBe(403);
      expect((await request.get('/api/history', { headers: newHeaders })).status()).toBe(403);
      expect((await request.get('/api/environments', { headers: newHeaders })).status()).toBe(403);
      expect(
        (
          await request.post('/api/execute', {
            headers: newHeaders,
            data: { method: 'GET', url: 'https://example.com' },
          })
        ).status(),
      ).toBe(403);

      // Audit event recorded.
      const auditRes = await request.get('/api/admin/audit?action=user.features_updated&limit=10', {
        headers: adminHeaders,
      });
      expect(auditRes.status()).toBe(200);
      const audit = (await auditRes.json()) as { items: Array<{ targetUserId: string | null; action: string }> };
      expect(audit.items.some((item) => item.targetUserId === createdUser.id && item.action === 'user.features_updated')).toBe(true);
    } finally {
      await request.delete(`/api/admin/users/${createdUser.id}`, { headers: adminHeaders });
    }
  });
});
