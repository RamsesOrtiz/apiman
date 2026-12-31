import { existsSync } from 'node:fs';
import process from 'node:process';
import { expect, test, type APIRequestContext } from '@playwright/test';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const TEST_USER =
  process.env.PLAYWRIGHT_AUTH_USER ??
  process.env.PROXY_AUTH_USER ??
  'testadmin';
const TEST_PASSWORD =
  process.env.PLAYWRIGHT_AUTH_PASSWORD ??
  process.env.PROXY_AUTH_PASSWORD ??
  'test-password-123';

async function getToken(request: APIRequestContext, username: string, password: string): Promise<string> {
  const res = await request.post('/api/auth/token', { data: { username, password } });
  expect(res.status()).toBe(200);
  return (await res.json()).token as string;
}

test.describe('Saved Reordering API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('REORDER-01: reorders collections and requests atomically, moves across collections, rejects duplicates and cross-user IDs', async ({ request }) => {
    const adminToken = await getToken(request, TEST_USER, TEST_PASSWORD);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const userAName = `reorda${Date.now()}`;
    const userBName = `reordb${Date.now()}`;
    const password = 'reorder-user-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Reorder A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Reorder B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    try {
      const tokenA = await getToken(request, userAName, password);
      const tokenB = await getToken(request, userBName, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };

      const wsA = (await (await request.get('/api/workspaces', { headers: headersA })).json())[0].id as string;
      const wsB = (await (await request.get('/api/workspaces', { headers: headersB })).json())[0].id as string;

      const col1 = (await (await request.post(`/api/workspaces/${wsA}/collections`, { headers: headersA, data: { name: 'Alpha' } })).json()).id as string;
      const col2 = (await (await request.post(`/api/workspaces/${wsA}/collections`, { headers: headersA, data: { name: 'Beta' } })).json()).id as string;
      const colB = (await (await request.post(`/api/workspaces/${wsB}/collections`, { headers: headersB, data: { name: 'Foreign' } })).json()).id as string;

      const req1 = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'One', collectionId: col1, method: 'GET', url: 'https://example.com/1', headers: [], body: '', allowPrivateNetwork: false },
      })).json()).id as string;
      const req2 = (await (await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'Two', collectionId: col1, method: 'GET', url: 'https://example.com/2', headers: [], body: '', allowPrivateNetwork: false },
      })).json()).id as string;

      // Reorder collections: Beta before Alpha
      expect((await request.post(`/api/workspaces/${wsA}/collections/reorder`, {
        headers: headersA,
        data: { orderedIds: [col2, col1] },
      })).status()).toBe(200);

      // Reorder requests within Alpha: Two before One
      expect((await request.post(`/api/workspaces/${wsA}/requests/reorder`, {
        headers: headersA,
        data: { collectionId: col1, orderedIds: [req2, req1] },
      })).status()).toBe(200);

      const treeAfterReorder = (await (await request.get(`/api/workspaces/${wsA}/tree`, { headers: headersA })).json()) as {
        collections: Array<{ id: string; sortOrder: number }>;
        requests: Array<{ id: string; collectionId: string | null; sortOrder: number }>;
      };
      expect(treeAfterReorder.collections.map((c) => c.id)).toEqual([col2, col1]);
      expect(treeAfterReorder.requests.map((r) => r.id)).toEqual([req2, req1]);

      // Cross-collection move via reorder
      expect((await request.post(`/api/workspaces/${wsA}/requests/reorder`, {
        headers: headersA,
        data: { collectionId: col2, orderedIds: [req1] },
      })).status()).toBe(200);

      const treeAfterMove = (await (await request.get(`/api/workspaces/${wsA}/tree`, { headers: headersA })).json()) as typeof treeAfterReorder;
      expect(treeAfterMove.requests.find((r) => r.id === req1)?.collectionId).toBe(col2);

      // PATCH /api/requests/:id supports sortOrder
      expect((await request.patch(`/api/requests/${req2}`, {
        headers: headersA,
        data: { sortOrder: 5 },
      })).status()).toBe(200);

      // Validation: duplicate IDs -> 400
      expect((await request.post(`/api/workspaces/${wsA}/collections/reorder`, {
        headers: headersA,
        data: { orderedIds: [col1, col1] },
      })).status()).toBe(400);

      // Ownership: cross-user collection ID -> 404
      expect((await request.post(`/api/workspaces/${wsA}/collections/reorder`, {
        headers: headersA,
        data: { orderedIds: [colB] },
      })).status()).toBe(404);
      expect((await request.post(`/api/workspaces/${wsA}/requests/reorder`, {
        headers: headersA,
        data: { collectionId: colB, orderedIds: [req1] },
      })).status()).toBe(404);
    } finally {
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
