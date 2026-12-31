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

test.describe('Audit Log Viewer API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('AUDIT-01: enforces admin-only RBAC, paginates, clamps limit, filters by action, and resolves usernames', async ({ request }) => {
    // 1. Unauthenticated -> 401
    expect((await request.get('/api/admin/audit', { headers: { 'X-Apiman-Client': 'local-ui' } })).status()).toBe(401);

    const adminToken = await getToken(request, TEST_USER, TEST_PASSWORD);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const regularUsername = `audituser${Date.now()}`;
    const regularPassword = 'audit-user-password-123';
    const created = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: regularUsername, email: regularUsername + '@example.com', displayName: 'Audit Regular', password: regularPassword, role: 'user' },
    });
    expect(created.status()).toBe(201);
    const regularUserId = (await created.json()).id as string;

    try {
      // 2. Regular user -> 403
      const regularToken = await getToken(request, regularUsername, regularPassword);
      const forbidden = await request.get('/api/admin/audit', {
        headers: { Authorization: `Bearer ${regularToken}` },
      });
      expect(forbidden.status()).toBe(403);

      // 3. Admin gets paginated response with limit clamping (500 -> 100)
      const listRes = await request.get('/api/admin/audit?page=1&limit=500', { headers: adminHeaders });
      expect(listRes.status()).toBe(200);
      const listBody = (await listRes.json()) as {
        items: Array<{
          id: number;
          action: string;
          actorUsername: string | null;
          targetUsername: string | null;
          details: Record<string, unknown>;
          createdAt: string;
        }>;
        page: number;
        limit: number;
        total: number;
        totalPages: number;
      };
      expect(listBody.page).toBe(1);
      expect(listBody.limit).toBe(100);
      expect(listBody.total).toBeGreaterThanOrEqual(1);
      expect(listBody.totalPages).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(listBody.items)).toBe(true);

      // 4. Filter by action=user.created resolves actor and target usernames
      const filteredRes = await request.get('/api/admin/audit?action=user.created&limit=25', { headers: adminHeaders });
      expect(filteredRes.status()).toBe(200);
      const filtered = (await filteredRes.json()) as typeof listBody;
      expect(filtered.items.length).toBeGreaterThanOrEqual(1);
      expect(filtered.items.every((item) => item.action === 'user.created')).toBe(true);
      const targetEvent = filtered.items.find((item) => item.targetUsername === regularUsername);
      expect(targetEvent).toBeTruthy();
      expect(targetEvent?.actorUsername).toBe(TEST_USER);

      // 5. Read-only check: DELETE /api/admin/audit is not exposed
      const deleteAttempt = await request.delete('/api/admin/audit', { headers: adminHeaders });
      expect(deleteAttempt.status()).toBe(404);
    } finally {
      await request.delete(`/api/admin/users/${regularUserId}`, { headers: adminHeaders });
    }
  });
});
