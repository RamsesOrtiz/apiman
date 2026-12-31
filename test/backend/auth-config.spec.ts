import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { UI_HEADERS, getTokenFor, getValidToken } from './support';

test.describe('Encrypted Auth Config API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('AUTH-CFG-01: saves, restores, executes, redacts on export, and isolates structured auth across users', async ({
    request,
    playwright,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const userAName = `authcfga${Date.now()}`;
    const userBName = `authcfgb${Date.now()}`;
    const password = 'auth-cfg-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'AuthCfg A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'AuthCfg B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    const ctxA = await playwright.request.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3097' });
    let capturedHeaders: http.IncomingHttpHeaders = {};
    const echoServer = http.createServer((req, res) => {
      capturedHeaders = req.headers;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => echoServer.listen(0, '127.0.0.1', resolve));
    const echoAddr = echoServer.address();
    if (!echoAddr || typeof echoAddr === 'string') throw new Error('Failed to bind echo server');
    const echoUrl = `http://127.0.0.1:${echoAddr.port}/check`;

    try {
      const tokenA = await getTokenFor(request, userAName, password);
      const tokenB = await getTokenFor(request, userBName, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };

      const wsA = (await (await request.get('/api/workspaces', { headers: headersA })).json())[0].id as string;

      // Save bearer auth request
      const saved = await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: {
          name: 'Bearer Request',
          method: 'GET',
          url: echoUrl,
          headers: [],
          auth: { type: 'bearer', token: 'super-secret-bearer-token' },
          body: '',
          allowPrivateNetwork: true,
        },
      });
      expect(saved.status()).toBe(201);
      const requestId = (await saved.json()).id as string;

      // Read back decrypted auth (never returns raw auth_encrypted)
      const fetched = (await (await request.get(`/api/requests/${requestId}`, { headers: headersA })).json()) as Record<string, unknown>;
      expect(fetched.auth).toEqual({ type: 'bearer', token: 'super-secret-bearer-token' });
      expect(fetched).not.toHaveProperty('authEncrypted');
      expect(fetched).not.toHaveProperty('auth_encrypted');

      // Cross-user access -> 404
      expect((await request.get(`/api/requests/${requestId}`, { headers: headersB })).status()).toBe(404);

      // Execute via cookie session so history records encrypted auth
      expect((await ctxA.post('/api/auth/session', { headers: UI_HEADERS, data: { username: userAName, password } })).status()).toBe(200);
      const execBearer = await ctxA.post('/api/execute', {
        headers: UI_HEADERS,
        data: {
          method: 'GET',
          url: echoUrl,
          headers: {},
          auth: { type: 'bearer', token: 'super-secret-bearer-token' },
          body: '',
          allowPrivateNetwork: true,
        },
      });
      expect(execBearer.status()).toBe(200);
      expect(capturedHeaders['authorization']).toBe('Bearer super-secret-bearer-token');

      // Export with redact=true masks auth token
      const exportedRedacted = await ctxA.get('/api/history/export?format=json&redact=true', { headers: UI_HEADERS });
      expect(exportedRedacted.status()).toBe(200);
      const redactedJson = (await exportedRedacted.json()) as { entries: Array<{ auth: { type: string; token?: string } }> };
      expect(redactedJson.entries[0]?.auth).toEqual({ type: 'bearer', token: '[REDACTED]' });

      // Basic auth execute
      const execBasic = await ctxA.post('/api/execute', {
        headers: UI_HEADERS,
        data: {
          method: 'GET',
          url: echoUrl,
          headers: {},
          auth: { type: 'basic', username: 'alice', password: 'pw' },
          body: '',
          allowPrivateNetwork: true,
        },
      });
      expect(execBasic.status()).toBe(200);
      expect(capturedHeaders['authorization']).toBe(`Basic ${Buffer.from('alice:pw').toString('base64')}`);

      // API Key auth execute
      const execApiKey = await ctxA.post('/api/execute', {
        headers: UI_HEADERS,
        data: {
          method: 'GET',
          url: echoUrl,
          headers: {},
          auth: { type: 'api-key', headerName: 'X-Custom-Key', value: 'key-123' },
          body: '',
          allowPrivateNetwork: true,
        },
      });
      expect(execApiKey.status()).toBe(200);
      expect(capturedHeaders['x-custom-key']).toBe('key-123');
    } finally {
      await ctxA.dispose();
      await new Promise<void>((resolve) => echoServer.close(() => resolve()));
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
