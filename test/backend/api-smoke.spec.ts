import { existsSync } from 'node:fs';
import http from 'node:http';
import process from 'node:process';
import { expect, test, type APIRequestContext } from '@playwright/test';

// Playwright may run test files in worker processes separate from its config loader.
// Load the same root .env here so test credentials match the server's credentials.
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
const TOKEN_TTL_SECONDS = Number(
  process.env.PLAYWRIGHT_TOKEN_TTL_SECONDS ?? process.env.PROXY_TOKEN_TTL_SECONDS ?? '3600',
);
const TEST_SERVER_BASE_URL = process.env.PLAYWRIGHT_USE_ISOLATED_SERVER === '1'
  ? 'http://127.0.0.1:3097'
  : process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3097';
const testServerPort = new URL(TEST_SERVER_BASE_URL).port;
const testServerPortSuffix = testServerPort ? `:${testServerPort}` : '';
const TEST_SERVER_HEALTH_URL = new URL('/api/health', TEST_SERVER_BASE_URL).toString();

async function getValidToken(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/auth/token', {
    data: { username: TEST_USER, password: TEST_PASSWORD },
  });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.tokenType).toBe('Bearer');
  expect(body.expiresIn).toBe(TOKEN_TTL_SECONDS);
  expect(typeof body.token).toBe('string');
  return body.token;
}

async function getTokenFor(request: APIRequestContext, username: string, password: string): Promise<string> {
  const res = await request.post('/api/auth/token', { data: { username, password } });
  expect(res.status()).toBe(200);
  return (await res.json()).token as string;
}

test.describe('apiman Proxy & Auth Smoke Tests', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers unless PLAYWRIGHT_ALLOW_DB_MUTATION=1.');
  test('HEALTH-01: GET /api/health returns 200 { ok: true } without auth', async ({ request }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  test('AUTH-01: POST /api/execute without token is blocked (401)', async ({ request }) => {
    const res = await request.post('/api/execute', {
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
        allowPrivateNetwork: true,
      },
    });
    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });

  test('AUTH-02: POST /api/auth/token with wrong password is blocked (401)', async ({ request }) => {
    const res = await request.post('/api/auth/token', {
      data: { username: TEST_USER, password: 'wrong-password' },
    });
    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });

  test('AUTH-03: POST /api/auth/token with valid credentials returns 200 Bearer token', async ({ request }) => {
    const res = await request.post('/api/auth/token', {
      data: { username: TEST_USER, password: TEST_PASSWORD },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.tokenType).toBe('Bearer');
    expect(body.expiresIn).toBe(TOKEN_TTL_SECONDS);
    expect(body.token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    const tokenClaims = JSON.parse(Buffer.from(body.token.split('.')[0], 'base64url').toString('utf8')) as {
      sub: string;
      ver: number;
    };
    expect(tokenClaims.sub).toMatch(/^[0-9a-f-]{36}$/i);
    expect(tokenClaims.ver).toBe(1);
  });

  test('AUTH-04: POST /api/execute with malformed token is blocked (401)', async ({ request }) => {
    const res = await request.post('/api/execute', {
      headers: { Authorization: 'Bearer invalid.token' },
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
        allowPrivateNetwork: true,
      },
    });
    expect(res.status()).toBe(401);
  });

  test('AUTH-05: POST /api/auth/token with missing fields returns 400', async ({ request }) => {
    const res = await request.post('/api/auth/token', {
      data: { username: '' },
    });
    expect(res.status()).toBe(400);
  });

  test('AUTH-06: Local UI login creates an HttpOnly session, authorizes proxy calls, and logout revokes it', async ({
    request,
  }) => {
    const uiHeaders = {
      Origin: 'http://127.0.0.1:5173',
      'X-Apiman-Client': 'local-ui',
    };

    const unauthenticatedSession = await request.get('/api/auth/session');
    expect(unauthenticatedSession.status()).toBe(200);
    expect(await unauthenticatedSession.json()).toEqual({ authenticated: false });

    const unauthenticatedUiRequest = await request.post('/api/execute', {
      headers: uiHeaders,
      data: { method: 'GET', url: TEST_SERVER_HEALTH_URL, allowPrivateNetwork: true },
    });
    expect(unauthenticatedUiRequest.status()).toBe(401);

    const invalidLogin = await request.post('/api/auth/session', {
      headers: uiHeaders,
      data: { username: TEST_USER, password: 'wrong-password' },
    });
    expect(invalidLogin.status()).toBe(401);
    expect(invalidLogin.headers()['set-cookie']).toBeUndefined();

    const login = await request.post('/api/auth/session', {
      headers: uiHeaders,
      data: { username: TEST_USER, password: TEST_PASSWORD },
    });
    expect(login.status()).toBe(200);
    const loginPayload = await login.json();
    expect(loginPayload.authenticated).toBe(true);
    expect(loginPayload.user.role).toBe('admin');
    const cookie = login.headers()['set-cookie'];
    expect(cookie).toContain('apiman_session=');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(loginPayload).not.toHaveProperty('token');

    const authenticatedSession = await request.get('/api/auth/session');
    const authenticatedSessionPayload = await authenticatedSession.json();
    expect(authenticatedSessionPayload.authenticated).toBe(true);
    expect(typeof authenticatedSessionPayload.displayName).toBe('string');

    const proxyResponse = await request.post('/api/execute', {
      headers: uiHeaders,
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
        allowPrivateNetwork: true,
      },
    });
    expect(proxyResponse.status()).toBe(200);
    expect((await proxyResponse.json()).body).toBe('{"ok":true}');

    const logout = await request.post('/api/auth/logout', { headers: uiHeaders });
    expect(logout.status()).toBe(200);
    expect(await logout.json()).toEqual({ authenticated: false });
    expect(logout.headers()['set-cookie']).toContain('Max-Age=0');

    const revokedSession = await request.get('/api/auth/session');
    expect(await revokedSession.json()).toEqual({ authenticated: false });
    const revokedProxyCall = await request.post('/api/execute', {
      headers: uiHeaders,
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
        allowPrivateNetwork: true,
      },
    });
    expect(revokedProxyCall.status()).toBe(401);
  });

  test('AUTH-07: Session login rejects requests from non-local origins', async ({ request }) => {
    const res = await request.post('/api/auth/session', {
      headers: {
        Origin: 'https://untrusted.example',
        'X-Apiman-Client': 'local-ui',
      },
      data: { username: TEST_USER, password: TEST_PASSWORD },
    });
    expect(res.status()).toBe(403);
    expect(res.headers()['set-cookie']).toBeUndefined();
  });

  test('AUTH-08: An SQLite user created by an admin can log in with a local UI session', async ({ request }) => {
    const adminToken = await getValidToken(request);
    const username = `authuser${Date.now()}`;
    const password = 'auth-user-password-123';
    const created = await request.post('/api/admin/users', {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { username, displayName: 'Auth API User', password, role: 'user' },
    });
    expect(created.status()).toBe(201);
    const userId = (await created.json()).id as string;

    try {
      const login = await request.post('/api/auth/session', {
        headers: {
          Origin: 'http://127.0.0.1:5173',
          'X-Apiman-Client': 'local-ui',
        },
        data: { username, password },
      });
      expect(login.status()).toBe(200);
      const payload = await login.json();
      expect(payload.authenticated).toBe(true);
      expect(payload.user.role).toBe('user');
      expect(login.headers()['set-cookie']).toContain('HttpOnly');
    } finally {
      const removed = await request.delete(`/api/admin/users/${userId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(removed.status()).toBe(200);
    }
  });

  test('PROXY-01: POST /api/execute with valid Bearer token returns 200 {"ok":true}', async ({ request }) => {
    const token = await getValidToken(request);
    const res = await request.post('/api/execute', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
        allowPrivateNetwork: true,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe(200);
    expect(body.body).toBe('{"ok":true}');
    expect(body.timeMs).toBeGreaterThanOrEqual(0);
    expect(body.sizeBytes).toBe(11);
  });

  test('METHOD-01: Proxy forwards POST, PUT, and DELETE requests with headers and body', async ({ request }) => {
    const token = await getValidToken(request);

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            method: req.method,
            customHeader: req.headers['x-custom-test'],
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind local echo server');
    }
    const targetUrl = `http://127.0.0.1:${address.port}/echo`;

    try {
      for (const method of ['POST', 'PUT', 'DELETE'] as const) {
        const payload = JSON.stringify({ action: method.toLowerCase() });
        const res = await request.post('/api/execute', {
          headers: { Authorization: `Bearer ${token}` },
          data: {
            method,
            url: targetUrl,
            allowPrivateNetwork: true,
            headers: {
              'Content-Type': 'application/json',
              'X-Custom-Test': 'apiman-smoke',
            },
            body: payload,
          },
        });
        expect(res.status()).toBe(200);
        const proxyResult = await res.json();
        expect(proxyResult.status).toBe(200);
        const echoed = JSON.parse(proxyResult.body);
        expect(echoed).toEqual({
          method,
          customHeader: 'apiman-smoke',
          body: payload,
        });
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('METHOD-02: Proxy forwards PATCH, HEAD, and OPTIONS requests', async ({ request }) => {
    const token = await getValidToken(request);
    const server = http.createServer((req, res) => {
      res.setHeader('X-Echo-Method', req.method ?? '');
      if (req.method === 'OPTIONS') {
        res.setHeader('Allow', 'GET, HEAD, OPTIONS');
      }
      res.statusCode = 204;
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind local method-check server');
    }

    try {
      for (const method of ['PATCH', 'HEAD', 'OPTIONS'] as const) {
        const res = await request.post('/api/execute', {
          headers: { Authorization: `Bearer ${token}` },
          data: {
            method,
            url: `http://127.0.0.1:${address.port}/method-check`,
            allowPrivateNetwork: true,
          },
        });
        expect(res.status()).toBe(200);
        const result = await res.json();
        expect(result.status).toBe(204);
        expect(result.headers['x-echo-method']).toBe(method);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('HISTORY-01: Cookie requests persist full history and support delete and clear', async ({ request }) => {
    const uiHeaders = { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' };
    const login = await request.post('/api/auth/session', { headers: uiHeaders, data: { username: TEST_USER, password: TEST_PASSWORD } });
    expect(login.status()).toBe(200);
    const send = await request.post('/api/execute', {
      headers: uiHeaders,
      data: { method: 'GET', url: TEST_SERVER_HEALTH_URL, headers: { 'X-History-Test': 'saved' }, requestHeaders: [{ key: 'X-History-Test', value: 'saved', enabled: true }, { key: 'X-Off', value: 'kept', enabled: false }], body: '', allowPrivateNetwork: true },
    });
    expect(send.status()).toBe(200);
    const historyId = (await send.json()).historyId as string;
    expect(historyId).toMatch(/^[0-9a-f-]{36}$/i);
    const list = await request.get('/api/history', { headers: { 'X-Apiman-Client': 'local-ui' } });
    expect(list.status()).toBe(200);
    expect((await list.json()).some((row: { id: string }) => row.id === historyId)).toBe(true);
    const detail = await request.get(`/api/history/${historyId}`, { headers: { 'X-Apiman-Client': 'local-ui' } });
    const full = await detail.json();
    expect(full.headers).toEqual([{ key: 'X-History-Test', value: 'saved', enabled: true }, { key: 'X-Off', value: 'kept', enabled: false }]);
    expect(full.allowPrivateNetwork).toBe(1);
    expect(full.response.body).toBe('{"ok":true}');
    expect((await request.delete(`/api/history/${historyId}`, { headers: uiHeaders })).status()).toBe(200);
    expect((await request.get(`/api/history/${historyId}`, { headers: { 'X-Apiman-Client': 'local-ui' } })).status()).toBe(404);
    expect((await request.delete('/api/history', { headers: uiHeaders })).status()).toBe(200);
  });

  test('RBAC-01: User ownership, saved request CRUD, admin guardrails, and token revocation', async ({ request }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const selfDisable = await request.patch('/api/admin/users/not-used', { headers: adminHeaders, data: { isActive: false } });
    expect(selfDisable.status()).toBe(404);
    const self = await request.get('/api/auth/session');
    expect((await self.json()).authenticated).toBe(false);
    const adminSession = await request.post('/api/auth/session', { headers: { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' }, data: { username: TEST_USER, password: TEST_PASSWORD } });
    const adminId = (await adminSession.json()).user.id as string;
    expect((await request.patch(`/api/admin/users/${adminId}`, { headers: adminHeaders, data: { isActive: false } })).status()).toBe(409);
    expect((await request.delete(`/api/admin/users/${adminId}`, { headers: adminHeaders })).status()).toBe(409);

    const username = `apiuser${Date.now()}`;
    const created = await request.post('/api/admin/users', { headers: adminHeaders, data: { username, displayName: 'API User', password: 'user-password-123', role: 'user' } });
    expect(created.status()).toBe(201);
    const userId = (await created.json()).id as string;
    const userToken = await getTokenFor(request, username, 'user-password-123');
    const userHeaders = { Authorization: `Bearer ${userToken}` };
    expect((await request.get('/api/admin/users', { headers: userHeaders })).status()).toBe(403);
    const userSession = await request.post('/api/auth/session', { headers: { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' }, data: { username, password: 'user-password-123' } });
    expect(userSession.status()).toBe(200);
    const automationRequest = await request.post('/api/execute', { headers: userHeaders, data: { method: 'GET', url: TEST_SERVER_HEALTH_URL, allowPrivateNetwork: true } });
    expect(automationRequest.status()).toBe(200);
    expect((await (await request.get('/api/history', { headers: userHeaders })).json()).length).toBe(0);
    const workspaces = await request.get('/api/workspaces', { headers: userHeaders });
    const workspaceId = (await workspaces.json())[0].id as string;
    const collection = await request.post(`/api/workspaces/${workspaceId}/collections`, { headers: userHeaders, data: { name: 'Tests' } });
    const collectionId = (await collection.json()).id as string;
    const saved = await request.post(`/api/workspaces/${workspaceId}/requests`, { headers: userHeaders, data: { name: 'Health', collectionId, method: 'GET', url: TEST_SERVER_HEALTH_URL, headers: [], body: '', allowPrivateNetwork: true } });
    const requestId = (await saved.json()).id as string;
    expect((await request.get(`/api/requests/${requestId}`, { headers: adminHeaders })).status()).toBe(404);
    expect((await request.patch(`/api/requests/${requestId}`, { headers: userHeaders, data: { name: 'Updated health', collectionId: null } })).status()).toBe(200);
    expect((await (await request.get(`/api/requests/${requestId}`, { headers: userHeaders })).json()).name).toBe('Updated health');
    expect((await request.patch(`/api/requests/${requestId}`, { headers: userHeaders, data: { collectionId } })).status()).toBe(200);
    expect((await request.delete(`/api/collections/${collectionId}`, { headers: userHeaders })).status()).toBe(200);
    const tree = await request.get(`/api/workspaces/${workspaceId}/tree`, { headers: userHeaders });
    expect((await tree.json()).requests[0].collectionId).toBeNull();
    expect((await request.delete(`/api/requests/${requestId}`, { headers: userHeaders })).status()).toBe(200);
    expect((await request.get(`/api/requests/${requestId}`, { headers: userHeaders })).status()).toBe(404);
    expect((await request.post(`/api/admin/users/${userId}/password`, { headers: adminHeaders, data: { password: 'new-user-password-456' } })).status()).toBe(200);
    expect((await request.get('/api/workspaces', { headers: userHeaders })).status()).toBe(401);
    expect((await request.get('/api/workspaces', { headers: { 'X-Apiman-Client': 'local-ui' } })).status()).toBe(401);
    expect((await request.delete(`/api/admin/users/${userId}`, { headers: adminHeaders })).status()).toBe(200);
  });

  test('HISTORY-02: History caps stored response bodies and enforces the per-user limit', async ({ request }) => {
    const uiHeaders = { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' };
    const login = await request.post('/api/auth/session', { headers: uiHeaders, data: { username: TEST_USER, password: TEST_PASSWORD } });
    expect(login.status()).toBe(200);
    const server = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('0123456789abcdefghijklmnopqrstuv'); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Failed to bind history response server');
    try {
      for (let i = 0; i < 12; i += 1) {
        const result = await request.post('/api/execute', { headers: uiHeaders, data: { method: 'GET', url: `http://127.0.0.1:${address.port}/large`, allowPrivateNetwork: true } });
        expect(result.status()).toBe(200);
        if (i === 11) {
          const id = (await result.json()).historyId as string;
          const detail = await (await request.get(`/api/history/${id}`, { headers: { 'X-Apiman-Client': 'local-ui' } })).json();
          expect(detail.responseBodyTruncated).toBe(1);
          expect(Buffer.byteLength(detail.response.body)).toBe(16);
          expect(detail.responseSizeBytes).toBe(32);
        }
      }
      const list = await request.get('/api/history?limit=100', { headers: { 'X-Apiman-Client': 'local-ui' } });
      expect((await list.json()).length).toBe(10);
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
  });

  test('AUTH-RATE-01: Five failed UI logins trigger a 15 minute cooldown', async ({ request }) => {
    const username = `rate${Date.now()}`;
    const headers = { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' };
    for (let index = 0; index < 5; index += 1) {
      const response = await request.post('/api/auth/session', { headers, data: { username, password: 'wrong-password' } });
      expect(response.status()).toBe(401);
    }
    const blocked = await request.post('/api/auth/session', { headers, data: { username, password: 'wrong-password' } });
    expect(blocked.status()).toBe(429);
  });

  test('VAL-01 & VAL-02: Unsupported method and disallowed protocol return 400', async ({ request }) => {
    const token = await getValidToken(request);

    const badMethod = await request.post('/api/execute', {
      headers: { Authorization: `Bearer ${token}` },
      data: { method: 'TRACE', url: 'https://example.com' },
    });
    expect(badMethod.status()).toBe(400);

    const badProtocol = await request.post('/api/execute', {
      headers: { Authorization: `Bearer ${token}` },
      data: { method: 'GET', url: 'file:///etc/passwd' },
    });
    expect(badProtocol.status()).toBe(400);
  });

  test('SEC-01 to SEC-05: SSRF metadata, private network gating, and CRLF injection are blocked', async ({
    request,
  }) => {
    const checks: Array<{
      check: string;
      target: string;
      expectedStatus: number;
      actualStatus: number;
      responseBody: string;
    }> = [];
    let failure: string | undefined;

    async function recordCheck(
      check: string,
      target: string,
      response: Awaited<ReturnType<APIRequestContext['post']>>,
      expectedStatus: number,
    ): Promise<void> {
      checks.push({
        check,
        target,
        expectedStatus,
        actualStatus: response.status(),
        responseBody: await response.text(),
      });
      expect(checks.at(-1)?.actualStatus, `${check} status`).toBe(expectedStatus);
    }

    try {
    const token = await getValidToken(request);
    const authHeaders = { Authorization: `Bearer ${token}` };

    const metaIpv4 = await request.post('/api/execute', {
      headers: authHeaders,
      data: {
        method: 'GET',
        url: 'http://169.254.169.254/latest/meta-data',
        allowPrivateNetwork: true,
      },
    });
    await recordCheck('SEC-01 IPv4 cloud metadata is blocked', 'http://169.254.169.254/latest/meta-data', metaIpv4, 403);

    const metaIpv6Mapped = await request.post('/api/execute', {
      headers: authHeaders,
      data: {
        method: 'GET',
        url: 'http://[::ffff:169.254.169.254]/',
        allowPrivateNetwork: true,
      },
    });
    await recordCheck('SEC-02 IPv4-mapped IPv6 cloud metadata is blocked', 'http://[::ffff:169.254.169.254]/', metaIpv6Mapped, 403);

    const privateDefault = await request.post('/api/execute', {
      headers: authHeaders,
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
      },
    });
    await recordCheck('SEC-03 private IPv4 is blocked by default', TEST_SERVER_HEALTH_URL, privateDefault, 403);

    const privateIpv6Default = await request.post('/api/execute', {
      headers: authHeaders,
      data: {
        method: 'GET',
        url: `http://[::ffff:127.0.0.1]${testServerPortSuffix}/api/health`,
      },
    });
    await recordCheck('SEC-04 IPv4-mapped IPv6 loopback is blocked by default', `http://[::ffff:127.0.0.1]${testServerPortSuffix}/api/health`, privateIpv6Default, 403);

    const crlfHeader = await request.post('/api/execute', {
      headers: authHeaders,
      data: {
        method: 'GET',
        url: 'https://example.com',
        headers: { 'X-Test': 'bad\r\nvalue' },
      },
    });
    await recordCheck('SEC-05 CRLF header injection is rejected', 'https://example.com', crlfHeader, 400);
    } catch (error) {
      failure = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      throw error;
    } finally {
      await test.info().attach('error-context.json', {
        body: Buffer.from(JSON.stringify({
          test: test.info().title,
          retry: test.info().retry,
          baseURL: TEST_SERVER_BASE_URL,
          checks,
          failure: failure ?? null,
          troubleshooting: [
            'Compare actualStatus with expectedStatus to identify the first failing security check.',
            'A connection or resolution error before a check is recorded can indicate local test-server readiness or IPv6/DNS behavior.',
            'Compare this attachment across attempts in the Playwright HTML report to see whether the same check is intermittent.',
          ],
        }, null, 2)),
        contentType: 'application/json',
      });
    }
  });
});
