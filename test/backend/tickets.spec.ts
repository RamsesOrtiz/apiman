import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Support Tickets API (v7)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('TICKET-01: enforces workbench independence, validation, open cap, unread notifications, 10-msg auto-close, RBAC, soft delete, and metadata-only audit', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    const stamp = Date.now();
    const userAName = `tka${stamp}`;
    const userBName = `tkb${stamp}`;
    const admin2Name = `tkadm${stamp}`;
    const password = 'ticket-test-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Ticket User A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Ticket User B', password, role: 'user' },
    });
    const createAdm2 = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: admin2Name, email: admin2Name + '@example.com', displayName: 'Ticket Admin 2', password, role: 'admin' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    expect(createAdm2.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;
    const admin2Id = (await createAdm2.json()).id as string;

    try {
      // Revoke workbench from userA to verify tickets stay available regardless of workbench access.
      await request.put(`/api/admin/users/${userAId}/features`, {
        headers: adminHeaders,
        data: { features: [] },
      });

      const tokenA = await getTokenFor(request, userAName, password);
      const tokenB = await getTokenFor(request, userBName, password);
      const tokenAdm2 = await getTokenFor(request, admin2Name, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };
      const headersAdm2 = { Authorization: `Bearer ${tokenAdm2}` };

      // Workbench is revoked, yet tickets work.
      expect((await request.get('/api/workspaces', { headers: headersA })).status()).toBe(403);

      // Validation 400s.
      expect((await request.post('/api/tickets', { headers: headersA, data: { title: '', message: 'hi' } })).status()).toBe(400);
      expect((await request.post('/api/tickets', { headers: headersA, data: { title: 'ok', message: 'a'.repeat(4001) } })).status()).toBe(400);

      // User A creates a ticket with a unique secret phrase to assert audit never leaks body text.
      const secretPhrase = `secret-body-phrase-${stamp}`;
      const createRes = await request.post('/api/tickets', {
        headers: headersA,
        data: { title: 'Need help', message: `Hello admin ${secretPhrase}` },
      });
      expect(createRes.status()).toBe(201);
      const created = (await createRes.json()) as { ticket: { id: string; messageCount: number; status: string } };
      expect(created.ticket.messageCount).toBe(1);
      expect(created.ticket.status).toBe('open');
      const ticketId = created.ticket.id;

      // Both admins see unread count >= 1; user A sees 0.
      expect(((await (await request.get('/api/tickets/unread-count', { headers: adminHeaders })).json()) as { count: number }).count).toBeGreaterThanOrEqual(1);
      expect(((await (await request.get('/api/tickets/unread-count', { headers: headersAdm2 })).json()) as { count: number }).count).toBeGreaterThanOrEqual(1);
      expect(((await (await request.get('/api/tickets/unread-count', { headers: headersA })).json()) as { count: number }).count).toBe(0);

      // Cross-user access -> 404. Regular user status update / delete -> 403.
      expect((await request.get(`/api/tickets/${ticketId}`, { headers: headersB })).status()).toBe(404);
      expect((await request.post(`/api/tickets/${ticketId}/messages`, { headers: headersB, data: { message: 'hijack' } })).status()).toBe(404);
      expect((await request.patch(`/api/tickets/${ticketId}`, { headers: headersA, data: { status: 'resolved' } })).status()).toBe(403);
      expect((await request.delete(`/api/tickets/${ticketId}`, { headers: headersA })).status()).toBe(403);

      // Admin 2 opens ticket (clears Admin 2 unread for this ticket, even if parallel tests create other tickets), replies -> user A sees unread = 1.
      const adm2DetailRes = await request.get(`/api/tickets/${ticketId}`, { headers: headersAdm2 });
      expect(adm2DetailRes.status()).toBe(200);
      expect(((await adm2DetailRes.json()) as { ticket: { unread: boolean } }).ticket.unread).toBe(false);
      const adm2ListAfterRead = (await (await request.get('/api/tickets', { headers: headersAdm2 })).json()) as {
        items: Array<{ id: string; unread: boolean }>;
      };
      expect(adm2ListAfterRead.items.find((t) => t.id === ticketId)?.unread).toBe(false);

      const replyRes = await request.post(`/api/tickets/${ticketId}/messages`, {
        headers: headersAdm2,
        data: { message: 'Looking into this now.' },
      });
      expect(replyRes.status()).toBe(201);
      const replyData = (await replyRes.json()) as { messageCount: number; status: string; message: { authorDisplayName: string } };
      expect(replyData.messageCount).toBe(2);
      expect(replyData.status).toBe('answered');
      expect(replyData.message.authorDisplayName).toBe('Ticket Admin 2');
      expect(((await (await request.get('/api/tickets/unread-count', { headers: headersA })).json()) as { count: number }).count).toBe(1);

      // User A reads -> unread clears.
      expect((await request.get(`/api/tickets/${ticketId}`, { headers: headersA })).status()).toBe(200);
      expect(((await (await request.get('/api/tickets/unread-count', { headers: headersA })).json()) as { count: number }).count).toBe(0);

      // Exchange messages until #10 -> auto-closes as closed_unsolved.
      for (let i = 3; i <= 10; i += 1) {
        const senderHeaders = i % 2 === 1 ? headersA : headersAdm2;
        const msgRes = await request.post(`/api/tickets/${ticketId}/messages`, {
          headers: senderHeaders,
          data: { message: `Message ${i}` },
        });
        expect(msgRes.status()).toBe(201);
        const msgPayload = (await msgRes.json()) as { messageCount: number; status: string; autoClosed: boolean };
        expect(msgPayload.messageCount).toBe(i);
        if (i === 10) {
          expect(msgPayload.status).toBe('closed_unsolved');
          expect(msgPayload.autoClosed).toBe(true);
        }
      }

      // Message #11 blocked with 409.
      expect(
        (await request.post(`/api/tickets/${ticketId}/messages`, { headers: headersA, data: { message: 'Too many' } })).status(),
      ).toBe(409);

      // Admin soft deletes ticket -> disappears for user A (404 + excluded from list), visible to admin as deleted (read-only 409).
      const delRes = await request.delete(`/api/tickets/${ticketId}`, {
        headers: headersAdm2,
        data: { statusMessage: 'Archived by admin.' },
      });
      expect(delRes.status()).toBe(200);
      expect((await request.get(`/api/tickets/${ticketId}`, { headers: headersA })).status()).toBe(404);
      const userAList = (await (await request.get('/api/tickets', { headers: headersA })).json()) as { items: Array<{ id: string }> };
      expect(userAList.items.some((t) => t.id === ticketId)).toBe(false);
      // ?status=deleted filter returns empty for regular user and contains ticket for admin.
      const userDeletedFilter = (await (await request.get('/api/tickets?status=deleted', { headers: headersA })).json()) as { items: Array<{ id: string }> };
      expect(userDeletedFilter.items).toHaveLength(0);
      const adminDeletedFilter = (await (await request.get('/api/tickets?status=deleted', { headers: adminHeaders })).json()) as { items: Array<{ id: string }> };
      expect(adminDeletedFilter.items.some((t) => t.id === ticketId)).toBe(true);

      const admDetail = (await (await request.get(`/api/tickets/${ticketId}`, { headers: adminHeaders })).json()) as {
        ticket: { status: string; statusMessage: string };
      };
      expect(admDetail.ticket.status).toBe('deleted');
      expect(admDetail.ticket.statusMessage).toBe('Archived by admin.');
      expect(
        (await request.post(`/api/tickets/${ticketId}/messages`, { headers: adminHeaders, data: { message: 'Blocked' } })).status(),
      ).toBe(409);
      expect(
        (await request.patch(`/api/tickets/${ticketId}`, { headers: adminHeaders, data: { status: 'open' } })).status(),
      ).toBe(409);

      // Enforce open ticket cap (default 5) for user A.
      for (let i = 1; i <= 5; i += 1) {
        expect(
          (await request.post('/api/tickets', { headers: headersA, data: { title: `Cap ${i}`, message: 'Body' } })).status(),
        ).toBe(201);
      }
      expect(
        (await request.post('/api/tickets', { headers: headersA, data: { title: 'Cap 6', message: 'Over limit' } })).status(),
      ).toBe(409);

      // Audit events contain metadata only (never message body).
      const auditRes = await request.get('/api/admin/audit?action=ticket.created&limit=20', { headers: adminHeaders });
      const auditText = await auditRes.text();
      expect(auditText).toContain('ticket.created');
      expect(auditText).not.toContain(secretPhrase);
    } finally {
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${admin2Id}`, { headers: adminHeaders });
    }
  });
});
