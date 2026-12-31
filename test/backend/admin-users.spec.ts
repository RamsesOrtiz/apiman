import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getValidToken } from './support';

test.describe('Admin Users contact fields & Edit API (v10 Wave 4)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('USERS-01: requires unique email, allows optional phone, supports editing profile fields, and omits PII from audit', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const stamp = Date.now();
    const u1 = `usr1${stamp}`;
    const u2 = `usr2${stamp}`;
    const email1 = `${u1}@example.com`;
    const email2 = `${u2}@example.com`;
    const phone1 = '+1 555-0101';

    // Missing or invalid email -> 400.
    expect(
      (await request.post('/api/admin/users', {
        headers: adminHeaders,
        data: { username: u1, displayName: 'User One', password: 'password-1234', role: 'user' },
      })).status(),
    ).toBe(400);
    expect(
      (await request.post('/api/admin/users', {
        headers: adminHeaders,
        data: { username: u1, displayName: 'User One', email: 'not-an-email', password: 'password-1234', role: 'user' },
      })).status(),
    ).toBe(400);

    // Create user 1 with email & phone.
    const create1 = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: u1, displayName: 'User One', email: email1, phone: phone1, password: 'password-1234', role: 'user' },
    });
    expect(create1.status()).toBe(201);
    const user1 = (await create1.json()) as { id: string; email: string; phone: string };
    expect(user1.email).toBe(email1.toLowerCase());
    expect(user1.phone).toBe(phone1);

    let user2Id = '';
    try {
      // Duplicate email (case-insensitive) -> 409.
      expect(
        (await request.post('/api/admin/users', {
          headers: adminHeaders,
          data: { username: u2, displayName: 'User Two', email: email1.toUpperCase(), password: 'password-1234', role: 'user' },
        })).status(),
      ).toBe(409);

      // Create user 2 without phone (optional).
      const create2 = await request.post('/api/admin/users', {
        headers: adminHeaders,
        data: { username: u2, displayName: 'User Two', email: email2, password: 'password-1234', role: 'user' },
      });
      expect(create2.status()).toBe(201);
      user2Id = (await create2.json()).id as string;

      // Edit user 1 profile fields (username, displayName, email, phone).
      const newEmail = `edited-${u1}@example.com`;
      const newPhone = '+1 555-9999';
      const newUsername = `${u1}edit`;
      const patchRes = await request.patch(`/api/admin/users/${user1.id}`, {
        headers: adminHeaders,
        data: { username: newUsername, displayName: 'User One Edited', email: newEmail, phone: newPhone },
      });
      expect(patchRes.status()).toBe(200);

      // Duplicate username/email on edit -> 409.
      expect(
        (await request.patch(`/api/admin/users/${user2Id}`, {
          headers: adminHeaders,
          data: { username: newUsername },
        })).status(),
      ).toBe(409);
      expect(
        (await request.patch(`/api/admin/users/${user2Id}`, {
          headers: adminHeaders,
          data: { email: newEmail },
        })).status(),
      ).toBe(409);

      // Verify updated list reflects changes.
      const list = (await (await request.get('/api/admin/users', { headers: adminHeaders })).json()) as Array<{
        id: string;
        username: string;
        displayName: string;
        email: string | null;
        phone: string | null;
      }>;
      const found = list.find((u) => u.id === user1.id);
      expect(found?.username).toBe(newUsername);
      expect(found?.displayName).toBe('User One Edited');
      expect(found?.email).toBe(newEmail);
      expect(found?.phone).toBe(newPhone);

      // Audit log stores changedFields metadata ONLY — never email or phone values!
      const auditText = await (await request.get('/api/admin/audit?action=user.updated&limit=10', { headers: adminHeaders })).text();
      expect(auditText).toContain('changedFields');
      expect(auditText).not.toContain(newEmail);
      expect(auditText).not.toContain(newPhone);
    } finally {
      await request.delete(`/api/admin/users/${user1.id}`, { headers: adminHeaders });
      if (user2Id) await request.delete(`/api/admin/users/${user2Id}`, { headers: adminHeaders });
    }
  });
});
