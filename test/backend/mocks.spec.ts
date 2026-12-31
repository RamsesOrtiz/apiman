import process from 'node:process';
import { expect, request as apiRequest, test } from '@playwright/test';
import { TEST_SERVER_BASE_URL, UI_HEADERS, getTokenFor, getValidToken } from './support';

test.describe('API Mock (v6)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('MOCK-01: validates fields, enforces per-user cap, session-gates live responder, supports same name with different methods, and isolates users', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userAName = `MockA${stamp}`;
    const userBName = `MockB${stamp}`;
    const password = 'mock-test-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Mock A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Mock B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    const sessionA = await apiRequest.newContext({ baseURL: TEST_SERVER_BASE_URL });
    const publicClient = await apiRequest.newContext({ baseURL: TEST_SERVER_BASE_URL });

    try {
      const tokenA = await getTokenFor(request, userAName, password);
      const tokenB = await getTokenFor(request, userBName, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };

      // Validation errors reject save.
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'bad name!', method: 'GET', statusCode: 200, headers: [], body: '' } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'ok', method: 'GET', statusCode: 99, headers: [], body: '' } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'bad-delay-lo', method: 'GET', statusCode: 200, delayMs: -1, headers: [], body: '' } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'bad-delay-hi', method: 'GET', statusCode: 200, delayMs: 5001, headers: [], body: '' } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'crlf', method: 'GET', statusCode: 200, headers: [{ key: 'X-Test', value: 'a\r\nb', enabled: true }], body: '' } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'ctrl', method: 'GET', statusCode: 200, headers: [{ key: 'X-Test', value: 'a\x07b', enabled: true }], body: '' } })).status(),
      ).toBe(400);
      for (const forbidden of ['Host', 'Set-Cookie', 'Content-Security-Policy', 'X-Content-Type-Options', 'Cache-Control']) {
        expect(
          (await request.post('/api/mocks', { headers: headersA, data: { name: `forb-${forbidden.toLowerCase()}`, method: 'GET', statusCode: 200, headers: [{ key: forbidden, value: 'x', enabled: true }], body: '' } })).status(),
        ).toBe(400);
      }
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'badjson', method: 'GET', statusCode: 200, headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }], body: '{invalid' } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'toobig', method: 'GET', statusCode: 200, headers: [], body: 'x'.repeat(512 * 1024 + 1) } })).status(),
      ).toBe(400);

      // Create GET and POST mocks with the same name.
      const getMockRes = await request.post('/api/mocks', {
        headers: headersA,
        data: {
          name: 'users',
          method: 'GET',
          statusCode: 201,
          headers: [
            { key: 'Content-Type', value: 'application/json', enabled: true },
            { key: 'X-Custom', value: 'hello-mock', enabled: true },
          ],
          body: '{"users":["alice"]}',
          isActive: true,
        },
      });
      expect(getMockRes.status()).toBe(201);
      const getMock = (await getMockRes.json()) as { id: string; path: string };
      expect(getMock.path).toBe(`/api/mock/${userAName.toLowerCase()}/get/users`);

      // Duplicate (same user, method, name) -> 409.
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'users', method: 'GET', statusCode: 200, headers: [], body: '' } })).status(),
      ).toBe(409);

      const postMockRes = await request.post('/api/mocks', {
        headers: headersA,
        data: {
          name: 'users',
          method: 'POST',
          statusCode: 202,
          headers: [{ key: 'Content-Type', value: 'text/plain', enabled: true }],
          body: 'accepted',
          isActive: true,
        },
      });
      expect(postMockRes.status()).toBe(201);

      // Unknown user, invalid slug, and signed-out owner all return the SAME uniform 404 (no enumeration).
      const unknownUserRes = await publicClient.get('/api/mock/doesnotexist999/get/users');
      expect(unknownUserRes.status()).toBe(404);
      expect(await unknownUserRes.json()).toEqual({ error: 'Mock endpoint could not be reached.' });

      const signedOutRes = await publicClient.get(getMock.path);
      expect(signedOutRes.status()).toBe(404);
      expect(await signedOutRes.json()).toEqual({ error: 'Mock endpoint could not be reached.' });

      // Owner signs IN -> live mock works with NO auth header!
      const loginA = await sessionA.post('/api/auth/session', { headers: UI_HEADERS, data: { username: userAName, password } });
      expect(loginA.status()).toBe(200);
      const loginABody = (await loginA.json()) as { user: { features?: string[] } };
      expect(Array.isArray(loginABody.user.features)).toBe(true);
      expect(loginABody.user.features).toContain('mocks');

      const badSlugRes = await publicClient.get(`/api/mock/${userAName.toLowerCase()}/get/${encodeURIComponent('bad!name')}`);
      expect(badSlugRes.status()).toBe(404);
      expect(await badSlugRes.json()).toEqual({ error: 'Mock endpoint could not be reached.' });

      const liveRes = await publicClient.get(getMock.path);
      expect(liveRes.status()).toBe(201);
      expect(liveRes.headers()['x-custom']).toBe('hello-mock');
      expect(liveRes.headers()['x-content-type-options']).toBe('nosniff');
      expect(liveRes.headers()['content-security-policy']).toBe('sandbox');
      expect(liveRes.headers()['cache-control']).toBe('no-store');
      expect(await liveRes.text()).toBe('{"users":["alice"]}');

      // Method mismatch -> 405 with Allow header.
      const mismatch = await publicClient.post(getMock.path);
      expect(mismatch.status()).toBe(405);
      expect(mismatch.headers()['allow']).toBe('GET');

      // Hit count incremented.
      const listA = (await (await request.get('/api/mocks', { headers: headersA })).json()) as {
        items: Array<{ id: string; hitCount: number; lastCalledAt: string | null }>;
      };
      const updatedGet = listA.items.find((i) => i.id === getMock.id)!;
      expect(updatedGet.hitCount).toBe(1);
      expect(updatedGet.lastCalledAt).not.toBeNull();

      // Cross-user PATCH/DELETE -> 404.
      expect((await request.patch(`/api/mocks/${getMock.id}`, { headers: headersB, data: { isActive: false } })).status()).toBe(404);
      expect((await request.delete(`/api/mocks/${getMock.id}`, { headers: headersB })).status()).toBe(404);

      // Explicit null values on PATCH return 400 instead of silently falling back.
      expect((await request.patch(`/api/mocks/${getMock.id}`, { headers: headersA, data: { name: null } })).status()).toBe(400);
      expect((await request.patch(`/api/mocks/${getMock.id}`, { headers: headersA, data: { statusCode: null } })).status()).toBe(400);

      // PATCH conflict when renaming onto an existing (method, name) -> 409.
      expect((await request.patch(`/api/mocks/${getMock.id}`, { headers: headersA, data: { method: 'POST' } })).status()).toBe(409);

      // Deactivating returns uniform 404 on live mock.
      expect((await request.patch(`/api/mocks/${getMock.id}`, { headers: headersA, data: { isActive: false } })).status()).toBe(200);
      const inactiveRes = await publicClient.get(getMock.path);
      expect(inactiveRes.status()).toBe(404);
      expect(await inactiveRes.json()).toEqual({ error: 'Mock endpoint could not be reached.' });

      // Enforce per-user cap (default 5 -> create 3 more, 6th returns 400).
      for (let i = 3; i <= 5; i += 1) {
        const res = await request.post('/api/mocks', {
          headers: headersA,
          data: {
            name: `m${i}`,
            method: i === 3 ? 'GET' : 'GET',
            statusCode: i === 3 ? 204 : 200,
            headers: i === 4 ? [{ key: 'Content-Type', value: 'text/html', enabled: true }] : [],
            body: i === 4 ? '<script>alert(1)</script>' : 'ok',
            delayMs: i === 5 ? 180 : 0,
            isActive: true,
          },
        });
        expect(res.status()).toBe(201);
      }
      expect(
        (await request.post('/api/mocks', { headers: headersA, data: { name: 'm6', method: 'GET', statusCode: 200, headers: [], body: 'ok' } })).status(),
      ).toBe(400);

      // 204 suppresses body; HTML forces CSP sandbox; delayMs waits.
      const noContentRes = await publicClient.get(`/api/mock/${userAName.toLowerCase()}/get/m3`);
      expect(noContentRes.status()).toBe(204);
      expect(await noContentRes.text()).toBe('');

      const htmlRes = await publicClient.get(`/api/mock/${userAName.toLowerCase()}/get/m4`);
      expect(htmlRes.status()).toBe(200);
      expect(htmlRes.headers()['content-security-policy']).toBe('sandbox');
      expect(htmlRes.headers()['x-content-type-options']).toBe('nosniff');

      const started = Date.now();
      const delayedRes = await publicClient.get(`/api/mock/${userAName.toLowerCase()}/get/m5`);
      expect(delayedRes.status()).toBe(200);
      expect(Date.now() - started).toBeGreaterThanOrEqual(150);

      // Owner logs out -> live mock stops responding with uniform 404 (no enumeration).
      await sessionA.post('/api/auth/logout', { headers: UI_HEADERS });
      const loggedOutPostRes = await publicClient.post(`/api/mock/${userAName.toLowerCase()}/post/users`);
      expect(loggedOutPostRes.status()).toBe(404);
      expect(await loggedOutPostRes.json()).toEqual({ error: 'Mock endpoint could not be reached.' });

      // Audit events logged.
      const auditRes = await request.get('/api/admin/audit?action=mock.created&limit=10', { headers: adminHeaders });
      const audit = (await auditRes.json()) as { items: Array<{ actorUserId: string | null; action: string }> };
      expect(audit.items.some((i) => i.actorUserId === userAId && i.action === 'mock.created')).toBe(true);

      // Revoking 'mocks' feature returns 403 on management API.
      await request.put(`/api/admin/users/${userBId}/features`, {
        headers: adminHeaders,
        data: { features: ['workbench'] },
      });
      const noMocksToken = await getTokenFor(request, userBName, password);
      expect((await request.get('/api/mocks', { headers: { Authorization: `Bearer ${noMocksToken}` } })).status()).toBe(403);
    } finally {
      await sessionA.dispose();
      await publicClient.dispose();
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
