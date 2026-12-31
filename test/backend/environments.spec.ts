import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { UI_HEADERS, getTokenFor, getValidToken } from './support';

test.describe('Environments & Variables API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('ENV-01: supports per-user CRUD, secret masking, server-side substitution, SSRF check, and cross-user 404', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const userAName = `enva${Date.now()}`;
    const userBName = `envb${Date.now()}`;
    const password = 'env-test-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Env A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Env B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    let capturedAuth: string | undefined;
    let capturedBody = '';
    const echoServer = http.createServer((req, res) => {
      capturedAuth = req.headers['authorization'];
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        capturedBody = Buffer.concat(chunks).toString('utf8');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => echoServer.listen(0, '127.0.0.1', resolve));
    const echoAddr = echoServer.address();
    if (!echoAddr || typeof echoAddr === 'string') throw new Error('Failed to bind echo server');
    const baseUrl = `http://127.0.0.1:${echoAddr.port}`;

    try {
      const tokenA = await getTokenFor(request, userAName, password);
      const tokenB = await getTokenFor(request, userBName, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };

      // Create Dev environment and activate it
      const createdEnv = await request.post('/api/environments', {
        headers: headersA,
        data: { name: 'Dev' },
      });
      expect(createdEnv.status()).toBe(201);
      const envId = (await createdEnv.json()).id as string;

      expect((await request.patch(`/api/environments/${envId}`, {
        headers: headersA,
        data: { isActive: true },
      })).status()).toBe(200);

      // Save plain and secret variables
      const saveVars = await request.put(`/api/environments/${envId}/variables`, {
        headers: headersA,
        data: {
          variables: [
            { key: 'baseUrl', value: baseUrl, isSecret: false, enabled: true },
            { key: 'apiToken', value: 'env-secret-token-xyz', isSecret: true, enabled: true },
            { key: 'metaHost', value: 'http://169.254.169.254/latest/meta-data', isSecret: false, enabled: true },
          ],
        },
      });
      expect(saveVars.status()).toBe(200);

      // Reading env returns masked secret (value: '', hasValue: true)
      const fetchedEnv = (await (await request.get(`/api/environments/${envId}`, { headers: headersA })).json()) as {
        variables: Array<{ key: string; value: string; hasValue: boolean; isSecret: boolean }>;
      };
      const secretVar = fetchedEnv.variables.find((v) => v.key === 'apiToken');
      expect(secretVar?.isSecret).toBe(true);
      expect(secretVar?.hasValue).toBe(true);
      expect(secretVar?.value).toBe('');

      // Server-side substitution into URL, body, and auth
      const exec = await request.post('/api/execute', {
        headers: headersA,
        data: {
          method: 'POST',
          url: '{{baseUrl}}/echo',
          headers: { 'Content-Type': 'application/json' },
          auth: { type: 'bearer', token: '{{apiToken}}' },
          body: '{"env":"{{baseUrl}}"}',
          allowPrivateNetwork: true,
        },
      });
      expect(exec.status()).toBe(200);
      expect(capturedAuth).toBe('Bearer env-secret-token-xyz');
      expect(capturedBody).toBe(`{"env":"${baseUrl}"}`);

      // SSRF protection still blocks a variable resolving to cloud metadata
      const ssrfBlocked = await request.post('/api/execute', {
        headers: headersA,
        data: {
          method: 'GET',
          url: '{{metaHost}}',
          allowPrivateNetwork: true,
        },
      });
      expect(ssrfBlocked.status()).toBe(403);

      // Cross-user isolation -> 404
      expect((await request.get(`/api/environments/${envId}`, { headers: headersB })).status()).toBe(404);
      expect((await request.patch(`/api/environments/${envId}`, { headers: headersB, data: { name: 'Stolen' } })).status()).toBe(404);
      expect((await request.delete(`/api/environments/${envId}`, { headers: headersB })).status()).toBe(404);

      // CSRF origin check rejects cookie-authenticated PUT with foreign/missing Origin -> 403
      const sessionRes = await request.post('/api/auth/session', {
        headers: UI_HEADERS,
        data: { username: userAName, password },
      });
      expect(sessionRes.status()).toBe(200);
      const setCookie = sessionRes.headers()['set-cookie'] ?? '';
      const cookiePair = setCookie.split(';')[0] ?? '';
      expect(cookiePair).toContain('apiman_session=');

      const csrfBlockedPut = await request.put(`/api/environments/${envId}/variables`, {
        headers: {
          Cookie: cookiePair,
          'X-Apiman-Client': 'local-ui',
          Origin: 'https://evil.example',
        },
        data: { variables: [] },
      });
      expect(csrfBlockedPut.status()).toBe(403);
    } finally {
      await new Promise<void>((resolve) => echoServer.close(() => resolve()));
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
