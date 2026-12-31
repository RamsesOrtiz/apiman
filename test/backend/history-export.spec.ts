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
const TEST_SERVER_BASE_URL = process.env.PLAYWRIGHT_USE_ISOLATED_SERVER === '1'
  ? 'http://127.0.0.1:3097'
  : process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3097';
const TEST_SERVER_HEALTH_URL = new URL('/api/health', TEST_SERVER_BASE_URL).toString();
const UI_HEADERS = {
  Origin: 'http://127.0.0.1:5173',
  'X-Apiman-Client': 'local-ui',
};

async function getAdminToken(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/auth/token', {
    data: { username: TEST_USER, password: TEST_PASSWORD },
  });
  expect(res.status()).toBe(200);
  return (await res.json()).token as string;
}

test.describe('History Export API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('HIST-EXPORT-01: enforces auth, validates format, redacts secrets, and isolates users', async ({
    request,
    playwright,
  }) => {
    // 1. Unauthenticated -> 401
    const unauth = await request.get('/api/history/export', { headers: UI_HEADERS });
    expect(unauth.status()).toBe(401);

    const adminToken = await getAdminToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const userAName = `expa${Date.now()}`;
    const userBName = `expb${Date.now()}`;
    const password = 'export-user-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Export User A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Export User B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    const ctxA = await playwright.request.newContext({ baseURL: TEST_SERVER_BASE_URL });
    const ctxB = await playwright.request.newContext({ baseURL: TEST_SERVER_BASE_URL });

    try {
      expect((await ctxA.post('/api/auth/session', { headers: UI_HEADERS, data: { username: userAName, password } })).status()).toBe(200);
      expect((await ctxB.post('/api/auth/session', { headers: UI_HEADERS, data: { username: userBName, password } })).status()).toBe(200);

      // 2. Invalid format -> 400 (also verifies /export is not swallowed by /:id)
      const invalidFormat = await ctxA.get('/api/history/export?format=xml', { headers: UI_HEADERS });
      expect(invalidFormat.status()).toBe(400);

      // 3. Seed distinct requests for user A and user B (including a secret header for A)
      const execA = await ctxA.post('/api/execute', {
        headers: UI_HEADERS,
        data: {
          method: 'GET',
          url: `${TEST_SERVER_HEALTH_URL}?owner=userA`,
          headers: { Authorization: 'Bearer super-secret-token-A', 'X-API-Key': 'key-secret-A' },
          requestHeaders: [
            { key: 'Authorization', value: 'Bearer super-secret-token-A', enabled: true },
            { key: 'X-API-Key', value: 'key-secret-A', enabled: true },
          ],
          body: '',
          allowPrivateNetwork: true,
        },
      });
      expect(execA.status()).toBe(200);

      const execB = await ctxB.post('/api/execute', {
        headers: UI_HEADERS,
        data: {
          method: 'GET',
          url: `${TEST_SERVER_HEALTH_URL}?owner=userB`,
          headers: {},
          requestHeaders: [],
          body: '',
          allowPrivateNetwork: true,
        },
      });
      expect(execB.status()).toBe(200);

      // 4. JSON export with redaction enabled
      const jsonRedacted = await ctxA.get('/api/history/export?format=json&redact=true', { headers: UI_HEADERS });
      expect(jsonRedacted.status()).toBe(200);
      expect(jsonRedacted.headers()['content-type']).toContain('application/json');
      expect(jsonRedacted.headers()['content-disposition']).toMatch(/^attachment; filename="apiman-history-\d{4}-\d{2}-\d{2}\.json"$/);
      expect(jsonRedacted.headers()['cache-control']).toBe('no-store');
      expect(jsonRedacted.headers()['x-content-type-options']).toBe('nosniff');

      const redactedPayload = (await jsonRedacted.json()) as {
        version: number;
        count: number;
        redacted: boolean;
        entries: Array<{ url: string; headers: Array<{ key: string; value: string }> }>;
      };
      expect(redactedPayload.version).toBe(1);
      expect(redactedPayload.count).toBe(1);
      expect(redactedPayload.redacted).toBe(true);
      expect(redactedPayload.entries[0]?.url).toContain('owner=userA');
      expect(redactedPayload.entries.some((entry) => entry.url.includes('owner=userB'))).toBe(false);
      expect(redactedPayload.entries[0]?.headers.find((h) => h.key === 'Authorization')?.value).toBe('[REDACTED]');
      expect(redactedPayload.entries[0]?.headers.find((h) => h.key === 'X-API-Key')?.value).toBe('[REDACTED]');

      // 5. JSON export with redaction disabled
      const jsonRaw = await ctxA.get('/api/history/export?format=json&redact=false', { headers: UI_HEADERS });
      expect(jsonRaw.status()).toBe(200);
      const rawPayload = (await jsonRaw.json()) as {
        redacted: boolean;
        entries: Array<{ headers: Array<{ key: string; value: string }> }>;
      };
      expect(rawPayload.redacted).toBe(false);
      expect(rawPayload.entries[0]?.headers.find((h) => h.key === 'Authorization')?.value).toBe('Bearer super-secret-token-A');

      // 6. TXT export
      const txtExport = await ctxA.get('/api/history/export?format=txt&redact=true', { headers: UI_HEADERS });
      expect(txtExport.status()).toBe(200);
      expect(txtExport.headers()['content-type']).toContain('text/plain');
      expect(txtExport.headers()['content-disposition']).toMatch(/^attachment; filename="apiman-history-\d{4}-\d{2}-\d{2}\.txt"$/);
      const txtBody = await txtExport.text();
      expect(txtBody).toContain('APIman Request History Export');
      expect(txtBody).toContain('owner=userA');
      expect(txtBody).not.toContain('owner=userB');
      expect(txtBody).not.toContain('super-secret-token-A');
      expect(txtBody).toContain('[REDACTED]');
    } finally {
      await ctxA.dispose();
      await ctxB.dispose();
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
