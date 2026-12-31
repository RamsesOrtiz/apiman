import process from 'node:process';
import { expect, test } from '@playwright/test';
import {
  TEST_PASSWORD,
  TEST_SERVER_BASE_URL,
  TEST_SERVER_HEALTH_URL,
  TEST_USER,
  TOKEN_TTL_SECONDS,
  UI_HEADERS,
  getTokenFor,
  getValidToken,
} from './support';

test.describe('Health & Auth API', () => {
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
    const unauthenticatedSession = await request.get('/api/auth/session');
    expect(unauthenticatedSession.status()).toBe(200);
    expect(await unauthenticatedSession.json()).toEqual({ authenticated: false });

    const unauthenticatedUiRequest = await request.post('/api/execute', {
      headers: UI_HEADERS,
      data: { method: 'GET', url: TEST_SERVER_HEALTH_URL, allowPrivateNetwork: true },
    });
    expect(unauthenticatedUiRequest.status()).toBe(401);

    const invalidLogin = await request.post('/api/auth/session', {
      headers: UI_HEADERS,
      data: { username: TEST_USER, password: 'wrong-password' },
    });
    expect(invalidLogin.status()).toBe(401);
    expect(invalidLogin.headers()['set-cookie']).toBeUndefined();

    const login = await request.post('/api/auth/session', {
      headers: UI_HEADERS,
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
      headers: UI_HEADERS,
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
        allowPrivateNetwork: true,
      },
    });
    expect(proxyResponse.status()).toBe(200);
    expect((await proxyResponse.json()).body).toBe('{"ok":true}');

    const logout = await request.post('/api/auth/logout', { headers: UI_HEADERS });
    expect(logout.status()).toBe(200);
    expect(await logout.json()).toEqual({ authenticated: false });
    expect(logout.headers()['set-cookie']).toContain('Max-Age=0');

    const revokedSession = await request.get('/api/auth/session');
    expect(await revokedSession.json()).toEqual({ authenticated: false });
    const revokedProxyCall = await request.post('/api/execute', {
      headers: UI_HEADERS,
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
      data: { username, email: username + '@example.com', displayName: 'Auth API User', password, role: 'user' },
    });
    expect(created.status()).toBe(201);
    const userId = (await created.json()).id as string;

    try {
      const login = await request.post('/api/auth/session', {
        headers: UI_HEADERS,
        data: { username, email: username + '@example.com', password },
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

  test('AUTH-PW-01: Self-service password change validates current password, revokes other sessions and bearer tokens, and keeps current session', async ({
    request,
    playwright,
  }) => {
    const unauth = await request.post('/api/account/password', {
      headers: UI_HEADERS,
      data: { currentPassword: 'any', newPassword: 'new-valid-password-123' },
    });
    expect(unauth.status()).toBe(401);

    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const username = `pwuser${Date.now()}`;
    const initialPassword = 'initial-password-123';
    const nextPassword = 'updated-password-456';

    const created = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username, email: username + '@example.com', displayName: 'PW Change User', password: initialPassword, role: 'user' },
    });
    expect(created.status()).toBe(201);
    const userId = (await created.json()).id as string;

    const sessionA = await playwright.request.newContext({ baseURL: TEST_SERVER_BASE_URL });
    const sessionB = await playwright.request.newContext({ baseURL: TEST_SERVER_BASE_URL });
    try {
      const oldBearer = await getTokenFor(request, username, initialPassword);
      expect((await sessionA.post('/api/auth/session', { headers: UI_HEADERS, data: { username, email: username + '@example.com', password: initialPassword } })).status()).toBe(200);
      expect((await sessionB.post('/api/auth/session', { headers: UI_HEADERS, data: { username, email: username + '@example.com', password: initialPassword } })).status()).toBe(200);

      expect((await sessionA.post('/api/account/password', {
        headers: UI_HEADERS,
        data: { currentPassword: 'wrong-password', newPassword: nextPassword },
      })).status()).toBe(401);

      expect((await sessionA.post('/api/account/password', {
        headers: UI_HEADERS,
        data: { currentPassword: initialPassword, newPassword: 'short' },
      })).status()).toBe(400);

      expect((await sessionA.post('/api/account/password', {
        headers: UI_HEADERS,
        data: { currentPassword: initialPassword, newPassword: initialPassword },
      })).status()).toBe(400);

      const changed = await sessionA.post('/api/account/password', {
        headers: UI_HEADERS,
        data: { currentPassword: initialPassword, newPassword: nextPassword },
      });
      expect(changed.status()).toBe(200);
      expect(await changed.json()).toEqual({ ok: true });

      expect((await sessionA.get('/api/workspaces', { headers: UI_HEADERS })).status()).toBe(200);
      expect((await sessionB.get('/api/workspaces', { headers: UI_HEADERS })).status()).toBe(401);
      expect((await request.get('/api/workspaces', { headers: { Authorization: `Bearer ${oldBearer}` } })).status()).toBe(401);

      expect((await request.post('/api/auth/token', { data: { username, email: username + '@example.com', password: initialPassword } })).status()).toBe(401);
      expect((await request.post('/api/auth/token', { data: { username, email: username + '@example.com', password: nextPassword } })).status()).toBe(200);
    } finally {
      await sessionA.dispose();
      await sessionB.dispose();
      await request.delete(`/api/admin/users/${userId}`, { headers: adminHeaders });
    }
  });

  test('AUTH-RATE-01: Five failed UI logins trigger a 15 minute cooldown', async ({ request }) => {
    const username = `rate${Date.now()}`;
    for (let index = 0; index < 5; index += 1) {
      const response = await request.post('/api/auth/session', { headers: UI_HEADERS, data: { username, email: username + '@example.com', password: 'wrong-password' } });
      expect(response.status()).toBe(401);
    }
    const blocked = await request.post('/api/auth/session', { headers: UI_HEADERS, data: { username, email: username + '@example.com', password: 'wrong-password' } });
    expect(blocked.status()).toBe(429);
  });

  test('AUTH-PW-THROTTLE-01: Five wrong currentPassword attempts throttle POST /api/account/password with 429 and Retry-After', async ({ request }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const username = `pwthrottle${Date.now()}`;
    const password = 'pw-throttle-password-123';

    const created = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username, email: username + '@example.com', displayName: 'PW Throttle User', password, role: 'user' },
    });
    expect(created.status()).toBe(201);
    const userId = (await created.json()).id as string;

    try {
      const userToken = await getTokenFor(request, username, password);
      const userHeaders = { Authorization: `Bearer ${userToken}` };

      for (let i = 0; i < 5; i += 1) {
        const res = await request.post('/api/account/password', {
          headers: userHeaders,
          data: { currentPassword: 'wrong-current-password', newPassword: 'new-valid-password-456' },
        });
        expect(res.status()).toBe(401);
      }

      const blocked = await request.post('/api/account/password', {
        headers: userHeaders,
        data: { currentPassword: 'wrong-current-password', newPassword: 'new-valid-password-456' },
      });
      expect(blocked.status()).toBe(429);
      expect(Number(blocked.headers()['retry-after'])).toBeGreaterThan(0);
    } finally {
      await request.delete(`/api/admin/users/${userId}`, { headers: adminHeaders });
    }
  });
});
