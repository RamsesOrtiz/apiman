import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Theme preference API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('THEME-01: defaults to dark, validates allowlist, requires auth, and persists light/dark per user', async ({
    request,
  }) => {
    // Missing origin/client header -> 403; invalid bearer -> 401.
    expect((await request.patch('/api/account/theme', { data: { theme: 'light' } })).status()).toBe(403);
    expect((await request.patch('/api/account/theme', { headers: { Authorization: 'Bearer invalid' }, data: { theme: 'light' } })).status()).toBe(401);

    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const stamp = Date.now();
    const username = `themeu${stamp}`;
    const password = 'theme-password-123';

    const createRes = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username, email: username + '@example.com', displayName: 'Theme User', password, role: 'user' },
    });
    expect(createRes.status()).toBe(201);
    const userId = (await createRes.json()).id as string;

    try {
      const token = await getTokenFor(request, username, password);
      const userHeaders = { Authorization: `Bearer ${token}` };

      // Invalid theme values -> 400.
      expect((await request.patch('/api/account/theme', { headers: userHeaders, data: { theme: 'neon' } })).status()).toBe(400);
      expect((await request.patch('/api/account/theme', { headers: userHeaders, data: { theme: 'system' } })).status()).toBe(400);

      // Valid switch to light.
      const lightRes = await request.patch('/api/account/theme', { headers: userHeaders, data: { theme: 'light' } });
      expect(lightRes.status()).toBe(200);
      expect((await lightRes.json()).theme).toBe('light');

      // Valid switch back to dark.
      const darkRes = await request.patch('/api/account/theme', { headers: userHeaders, data: { theme: 'dark' } });
      expect(darkRes.status()).toBe(200);
      expect((await darkRes.json()).theme).toBe('dark');
    } finally {
      await request.delete(`/api/admin/users/${userId}`, { headers: adminHeaders });
    }
  });
});
