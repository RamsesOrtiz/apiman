import process from 'node:process';
import { expect, test } from '@playwright/test';
import { TEST_PASSWORD, TEST_SERVER_HEALTH_URL, TEST_USER, UI_HEADERS, getTokenFor, getValidToken } from './support';

test.describe('RBAC & Ownership API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers unless PLAYWRIGHT_ALLOW_DB_MUTATION=1.');

  test('RBAC-01: User ownership, saved request CRUD, admin guardrails, and token revocation', async ({ request }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const selfDisable = await request.patch('/api/admin/users/not-used', { headers: adminHeaders, data: { isActive: false } });
    expect(selfDisable.status()).toBe(404);
    const self = await request.get('/api/auth/session');
    expect((await self.json()).authenticated).toBe(false);

    const adminSession = await request.post('/api/auth/session', { headers: UI_HEADERS, data: { username: TEST_USER, password: TEST_PASSWORD } });
    const adminId = (await adminSession.json()).user.id as string;
    expect((await request.patch(`/api/admin/users/${adminId}`, { headers: adminHeaders, data: { isActive: false } })).status()).toBe(409);
    expect((await request.delete(`/api/admin/users/${adminId}`, { headers: adminHeaders })).status()).toBe(409);

    const username = `apiuser${Date.now()}`;
    const created = await request.post('/api/admin/users', { headers: adminHeaders, data: { username, email: `${username}@example.com`, displayName: 'API User', password: 'user-password-123', role: 'user' } });
    expect(created.status()).toBe(201);
    const userId = (await created.json()).id as string;

    const userToken = await getTokenFor(request, username, 'user-password-123');
    const userHeaders = { Authorization: `Bearer ${userToken}` };
    expect((await request.get('/api/admin/users', { headers: userHeaders })).status()).toBe(403);
    const userSession = await request.post('/api/auth/session', { headers: UI_HEADERS, data: { username, password: 'user-password-123' } });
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

  test('RBAC-02: Signed-in admin and regular users cannot delete their own accounts', async ({ request }) => {
    const primaryAdminToken = await getValidToken(request);
    const primaryAdminHeaders = { Authorization: `Bearer ${primaryAdminToken}` };
    const secondaryAdminUsername = `selfadmin${Date.now()}`;
    const secondaryAdminPassword = 'secondary-admin-password-123';
    const regularUsername = `selfuser${Date.now()}`;
    const regularPassword = 'regular-user-password-123';

    const createdAdmin = await request.post('/api/admin/users', {
      headers: primaryAdminHeaders,
      data: {
        username: secondaryAdminUsername, email: secondaryAdminUsername + '@example.com',
        displayName: 'Secondary Admin',
        password: secondaryAdminPassword,
        role: 'admin',
      },
    });
    expect(createdAdmin.status()).toBe(201);
    const secondaryAdminId = (await createdAdmin.json()).id as string;

    const createdUser = await request.post('/api/admin/users', {
      headers: primaryAdminHeaders,
      data: {
        username: regularUsername, email: regularUsername + '@example.com',
        displayName: 'Regular User',
        password: regularPassword,
        role: 'user',
      },
    });
    expect(createdUser.status()).toBe(201);
    const regularUserId = (await createdUser.json()).id as string;

    try {
      const secondaryAdminToken = await getTokenFor(request, secondaryAdminUsername, secondaryAdminPassword);
      const secondaryAdminHeaders = { Authorization: `Bearer ${secondaryAdminToken}` };

      // Admin cannot modify their own profile, status, role, reset password, or delete themselves.
      const adminSelfDisable = await request.patch(`/api/admin/users/${secondaryAdminId}`, {
        headers: secondaryAdminHeaders,
        data: { isActive: false },
      });
      expect(adminSelfDisable.status()).toBe(409);

      const adminSelfDemote = await request.patch(`/api/admin/users/${secondaryAdminId}`, {
        headers: secondaryAdminHeaders,
        data: { role: 'user' },
      });
      expect(adminSelfDemote.status()).toBe(409);

      const adminSelfProfile = await request.patch(`/api/admin/users/${secondaryAdminId}`, {
        headers: secondaryAdminHeaders,
        data: { displayName: 'Changed Self' },
      });
      expect(adminSelfProfile.status()).toBe(409);

      const adminSelfPasswordReset = await request.post(`/api/admin/users/${secondaryAdminId}/password`, {
        headers: secondaryAdminHeaders,
        data: { password: 'new-self-password-123' },
      });
      expect(adminSelfPasswordReset.status()).toBe(409);
      expect((await adminSelfPasswordReset.json()).error).toContain('Change password');

      const adminSelfDelete = await request.delete(`/api/admin/users/${secondaryAdminId}`, {
        headers: secondaryAdminHeaders,
      });
      expect(adminSelfDelete.status()).toBe(409);
      expect((await adminSelfDelete.json()).error).toBe('You cannot delete your own account.');

      // Another admin CAN update the secondary admin's profile and reset their password.
      const otherAdminPatch = await request.patch(`/api/admin/users/${secondaryAdminId}`, {
        headers: primaryAdminHeaders,
        data: { displayName: 'Updated By Primary' },
      });
      expect(otherAdminPatch.status()).toBe(200);

      const otherAdminPasswordReset = await request.post(`/api/admin/users/${secondaryAdminId}/password`, {
        headers: primaryAdminHeaders,
        data: { password: 'reset-by-primary-123' },
      });
      expect(otherAdminPasswordReset.status()).toBe(200);

      const adminList = await request.get('/api/admin/users', { headers: primaryAdminHeaders });
      expect(adminList.status()).toBe(200);
      const users = (await adminList.json()) as Array<{ id: string }>;
      expect(users.some((user) => user.id === secondaryAdminId)).toBe(true);

      const regularToken = await getTokenFor(request, regularUsername, regularPassword);
      const userSelfDelete = await request.delete(`/api/admin/users/${regularUserId}`, {
        headers: { Authorization: `Bearer ${regularToken}` },
      });
      expect(userSelfDelete.status()).toBe(403);
      expect(users.some((user) => user.id === regularUserId)).toBe(true);
    } finally {
      await request.delete(`/api/admin/users/${regularUserId}`, { headers: primaryAdminHeaders });
      await request.delete(`/api/admin/users/${secondaryAdminId}`, { headers: primaryAdminHeaders });
    }
  });
});
