import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getValidToken, UI_HEADERS } from './support';

test.describe('Public auth requests via System Tickets (v10 Wave 6)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('AUTHREQ-01: uniform 202, admin-only visibility, approve registration, reset password, and IP throttle 429', async ({
    request,
  }) => {
    const uiHeaders = UI_HEADERS;
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const stamp = Date.now();
    const regUser = `reg${stamp}`;
    const regEmail = `${regUser}@example.com`;
    const otherUser = `oth${stamp}`;
    const otherEmail = `${otherUser}@example.com`;
    const createdIds: string[] = [];

    try {
      // Missing UI origin -> 403.
      expect(
        (await request.post('/api/auth/register-request', {
          data: { username: regUser, displayName: 'Reg User', email: regEmail },
        })).status(),
      ).toBe(403);

      // Submit registration request -> uniform 202 (no password collected).
      const regRes = await request.post('/api/auth/register-request', {
        headers: uiHeaders,
        data: { username: regUser, displayName: 'Reg User', email: regEmail, phone: '+1 555-0199' },
      });
      expect(regRes.status()).toBe(202);
      const regBody = (await regRes.json()) as { ok: boolean; message: string };
      expect(regBody.ok).toBe(true);
      expect(regBody.message).toContain('administrator review');

      // Duplicate open request for same email OR same username returns 409 Conflict with an error message.
      const dupRes = await request.post('/api/auth/register-request', {
        headers: uiHeaders,
        data: { username: regUser, displayName: 'Reg User', email: regEmail.toUpperCase() },
      });
      expect(dupRes.status()).toBe(409);
      expect(((await dupRes.json()) as { error: string }).error).toMatch(/already pending/i);
      const dupUserRes = await request.post('/api/auth/register-request', {
        headers: uiHeaders,
        data: { username: regUser.toUpperCase(), displayName: 'Reg User Dup', email: `other-${regEmail}` },
      });
      expect(dupUserRes.status()).toBe(409);
      expect(((await dupUserRes.json()) as { error: string }).error).toMatch(/already pending/i);

      // Admin sees EXACTLY ONE registration ticket for this username/email.
      const adminListRes = await request.get('/api/tickets', { headers: adminHeaders });
      expect(adminListRes.status()).toBe(200);
      const adminList = (await adminListRes.json()) as {
        items: Array<{ id: string; ticketType?: string; metadata?: { username?: string; email?: string } | null; unread: boolean }>;
      };
      const matchingRegTickets = adminList.items.filter(
        (t) =>
          t.ticketType === 'registration' &&
          (t.metadata?.username?.toLowerCase() === regUser.toLowerCase() || t.metadata?.email?.toLowerCase() === regEmail.toLowerCase()),
      );
      expect(matchingRegTickets).toHaveLength(1);
      const regTicket = matchingRegTickets[0];
      expect(regTicket).toBeTruthy();
      expect(regTicket?.metadata?.email).toBe(regEmail);

      // Create a regular user and verify they CANNOT see system tickets.
      const othCreate = await request.post('/api/admin/users', {
        headers: adminHeaders,
        data: { username: otherUser, displayName: 'Other User', email: otherEmail, password: 'other-password-123', role: 'user' },
      });
      expect(othCreate.status()).toBe(201);
      const othUserId = (await othCreate.json()).id as string;
      createdIds.push(othUserId);

      const othTokRes = await request.post('/api/auth/token', {
        data: { username: otherUser, password: 'other-password-123' },
      });
      expect(othTokRes.status()).toBe(200);
      const othHeaders = { Authorization: `Bearer ${(await othTokRes.json()).token as string}` };

      const userList = (await (await request.get('/api/tickets', { headers: othHeaders })).json()) as {
        items: Array<{ id: string; ticketType?: string }>;
      };
      expect(userList.items.some((t) => t.id === regTicket!.id)).toBe(false);
      expect((await request.get(`/api/tickets/${regTicket!.id}`, { headers: othHeaders })).status()).toBe(404);

      // Admin approves registration ticket -> creates working user.
      const approvedPassword = 'approved-user-pass-999';
      const approveRes = await request.post(`/api/tickets/${regTicket!.id}/approve-registration`, {
        headers: adminHeaders,
        data: { password: approvedPassword, role: 'user' },
      });
      expect(approveRes.status()).toBe(201);
      const approved = (await approveRes.json()) as { ok: boolean; userId: string; status: string };
      expect(approved.status).toBe('resolved');
      createdIds.push(approved.userId);

      // New user can obtain a token.
      const newTokRes = await request.post('/api/auth/token', {
        data: { username: regUser, password: approvedPassword },
      });
      expect(newTokRes.status()).toBe(200);
      const oldNewUserToken = (await newTokRes.json()).token as string;

      // Ticket detail JSON never contains plaintext password.
      const ticketDetailText = await (await request.get(`/api/tickets/${regTicket!.id}`, { headers: adminHeaders })).text();
      expect(ticketDetailText).not.toContain(approvedPassword);

      // Forgot password for existing user -> uniform 202.
      const forgotRes = await request.post('/api/auth/forgot-password', {
        headers: uiHeaders,
        data: { username: regUser, email: regEmail },
      });
      expect(forgotRes.status()).toBe(202);
      const forgotBody = (await forgotRes.json()) as { ok: boolean; message: string };
      expect(forgotBody.message).toBe('If the account exists, an administrator has been notified.');

      // Duplicate open forgot-password request returns 409 Conflict with an error message.
      const dupForgotRes = await request.post('/api/auth/forgot-password', {
        headers: uiHeaders,
        data: { username: regUser, displayName: 'Reg User', email: regEmail.toUpperCase() },
      });
      expect(dupForgotRes.status()).toBe(409);
      expect(((await dupForgotRes.json()) as { error: string }).error).toMatch(/already pending/i);

      // Admin fulfills password reset ticket -> rotates password & revokes old token.
      const adminList2 = (await (await request.get('/api/tickets', { headers: adminHeaders })).json()) as {
        items: Array<{ id: string; ticketType?: string; metadata?: { username?: string } | null }>;
      };
      const resetTicket = adminList2.items.find((t) => t.ticketType === 'password_reset' && t.metadata?.username === regUser);
      expect(resetTicket).toBeTruthy();

      const rotatedPassword = 'rotated-user-pass-888';
      const resetRes = await request.post(`/api/tickets/${resetTicket!.id}/reset-password`, {
        headers: adminHeaders,
        data: { password: rotatedPassword },
      });
      expect(resetRes.status()).toBe(200);

      // Old token revoked -> 401; new password works -> 200.
      expect((await request.get('/api/tickets', { headers: { Authorization: `Bearer ${oldNewUserToken}` } })).status()).toBe(401);
      expect(
        (await request.post('/api/auth/token', { data: { username: regUser, password: rotatedPassword } })).status(),
      ).toBe(200);

      // 5 requests have already been consumed from this local IP; 6th returns 429 + Retry-After.
      const throttled = await request.post('/api/auth/forgot-password', {
        headers: uiHeaders,
        data: { username: `extra${stamp}`, email: `extra${stamp}@example.com` },
      });
      expect(throttled.status()).toBe(429);
      expect(throttled.headers()['retry-after']).toBeTruthy();
    } finally {
      // Soft-delete system tickets created by this test so they don't pollute unread counts or the open cap.
      const remaining = (await (await request.get('/api/tickets', { headers: adminHeaders })).json()) as {
        items?: Array<{ id: string; ticketType?: string; metadata?: { username?: string } | null }>;
      };
      for (const t of remaining.items ?? []) {
        if (t.ticketType !== 'support' && t.metadata?.username?.includes(String(stamp))) {
          await request.delete(`/api/tickets/${t.id}`, { headers: adminHeaders }).catch(() => undefined);
        }
      }
      for (const id of createdIds) {
        await request.delete(`/api/admin/users/${id}`, { headers: adminHeaders }).catch(() => undefined);
      }
    }
  });
});
