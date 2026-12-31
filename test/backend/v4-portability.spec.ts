import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('v4 Duplicate & Portability API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('V4-01: duplicates saved requests, exports/imports redacted collections, and duplicates environments without secrets', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userAName = `v4a${stamp}`;
    const userBName = `v4b${stamp}`;
    const password = 'v4-test-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'V4 User A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'V4 User B', password, role: 'user' },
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
      const wsB = ((await (await request.get('/api/workspaces', { headers: headersB })).json()) as Array<{ id: string }>)[0]!.id;

      // Create collection & request with auth + sensitive header.
      const colRes = await request.post(`/api/workspaces/${wsA}/collections`, {
        headers: headersA,
        data: { name: 'Orders' },
      });
      expect(colRes.status()).toBe(201);
      const colId = (await colRes.json()).id as string;

      const reqRes = await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: {
          name: 'Create Order',
          method: 'POST',
          url: 'https://example.com/orders',
          headers: [
            { key: 'Content-Type', value: 'application/json', enabled: true },
            { key: 'Authorization', value: 'Bearer top-secret-hdr', enabled: true },
          ],
          auth: { type: 'bearer', token: 'top-secret-bearer' },
          body: '{"item":"book"}',
          allowPrivateNetwork: false,
          collectionId: colId,
        },
      });
      expect(reqRes.status()).toBe(201);
      const reqId = (await reqRes.json()).id as string;

      // Cross-user duplicate returns 404.
      expect((await request.post(`/api/requests/${reqId}/duplicate`, { headers: headersB })).status()).toBe(404);

      // Owner duplicate appends "(copy)".
      const dupRes = await request.post(`/api/requests/${reqId}/duplicate`, { headers: headersA });
      expect(dupRes.status()).toBe(201);
      const dupPayload = (await dupRes.json()) as { id: string; name: string };
      expect(dupPayload.name).toBe('Create Order (copy)');

      // Cross-user export returns 404.
      expect((await request.get(`/api/workspaces/${wsA}/export`, { headers: headersB })).status()).toBe(404);

      // Owner export redacts secrets by default.
      const exportRes = await request.get(`/api/workspaces/${wsA}/export`, { headers: headersA });
      expect(exportRes.status()).toBe(200);
      const exported = (await exportRes.json()) as {
        redacted: boolean;
        collections: Array<{ name: string }>;
        requests: Array<{
          name: string;
          collectionName: string | null;
          headers: Array<{ key: string; value: string }>;
          auth: { type: string; token?: string };
        }>;
      };
      expect(exported.redacted).toBe(true);
      expect(exported.collections.some((c) => c.name === 'Orders')).toBe(true);
      const origExported = exported.requests.find((r) => r.name === 'Create Order')!;
      expect(origExported.collectionName).toBe('Orders');
      expect(origExported.headers.find((h) => h.key === 'Authorization')?.value).toBe('[REDACTED]');
      expect(origExported.auth.token).toBe('[REDACTED]');

      // Import validation rejects unsupported HTTP methods.
      const badImport = await request.post(`/api/workspaces/${wsB}/import`, {
        headers: headersB,
        data: { requests: [{ name: 'Bad', method: 'TRACE', url: 'https://example.com', body: '' }] },
      });
      expect(badImport.status()).toBe(400);

      // Import exported bundle into User B's workspace.
      const importRes = await request.post(`/api/workspaces/${wsB}/import`, {
        headers: headersB,
        data: exported,
      });
      expect(importRes.status()).toBe(201);
      const importSummary = (await importRes.json()) as { collectionsCreated: number; requestsImported: number };
      expect(importSummary.collectionsCreated).toBe(1);
      expect(importSummary.requestsImported).toBe(2);

      // Environment duplicate copies non-secrets and clears secrets.
      const envRes = await request.post('/api/environments', {
        headers: headersA,
        data: { name: 'Staging' },
      });
      expect(envRes.status()).toBe(201);
      const envId = (await envRes.json()).id as string;

      const varsRes = await request.put(`/api/environments/${envId}/variables`, {
        headers: headersA,
        data: {
          variables: [
            { key: 'BASE_URL', value: 'https://staging.example.com', isSecret: false, enabled: true },
            { key: 'API_TOKEN', value: 'super-secret-value', isSecret: true, enabled: true },
          ],
        },
      });
      expect(varsRes.status()).toBe(200);

      // Cross-user duplicate returns 404.
      expect((await request.post(`/api/environments/${envId}/duplicate`, { headers: headersB })).status()).toBe(404);

      const envDupRes = await request.post(`/api/environments/${envId}/duplicate`, { headers: headersA });
      expect(envDupRes.status()).toBe(201);
      const envDup = (await envDupRes.json()) as { id: string; name: string; isActive: number };
      expect(envDup.name).toBe('Staging (copy)');
      expect(envDup.isActive).toBe(0);

      const envDupDetail = (await (await request.get(`/api/environments/${envDup.id}`, { headers: headersA })).json()) as {
        variables: Array<{ key: string; value: string; hasValue: boolean; isSecret: boolean }>;
      };
      const baseVar = envDupDetail.variables.find((v) => v.key === 'BASE_URL')!;
      const secretVar = envDupDetail.variables.find((v) => v.key === 'API_TOKEN')!;
      expect(baseVar.value).toBe('https://staging.example.com');
      expect(secretVar.isSecret).toBe(true);
      expect(secretVar.value).toBe('');
      expect(secretVar.hasValue).toBe(false);
    } finally {
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
