import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getTokenFor, getValidToken } from './support';

test.describe('Docs API (v9 Wave 4)', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('DOCS-01: CRUD, style allowlists, duplicate, search/tag/sort, cross-user 404, revocation 403, and metadata-only audit', async ({
    request,
  }) => {
    const adminToken = await getValidToken(request);
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };
    const stamp = Date.now();
    const userAName = `docsa${stamp}`;
    const userBName = `docsb${stamp}`;
    const password = 'docs-password-123';

    const createA = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userAName, email: userAName + '@example.com', displayName: 'Docs A', password, role: 'user' },
    });
    const createB = await request.post('/api/admin/users', {
      headers: adminHeaders,
      data: { username: userBName, email: userBName + '@example.com', displayName: 'Docs B', password, role: 'user' },
    });
    expect(createA.status()).toBe(201);
    expect(createB.status()).toBe(201);
    const userAId = (await createA.json()).id as string;
    const userBId = (await createB.json()).id as string;

    try {
      const tokenA = await getTokenFor(request, userAName, password);
      const tokenB = await getTokenFor(request, userBName, password);
      const headersA = { Authorization: `Bearer ${tokenA}` };
      const headersB = { Authorization: `Bearer ${tokenB}` };

      // Create a REST request owned by A to link to a doc.
      const wsA = ((await (await request.get('/api/workspaces', { headers: headersA })).json()) as Array<{ id: string }>)[0]!.id;
      const reqRes = await request.post(`/api/workspaces/${wsA}/requests`, {
        headers: headersA,
        data: { name: 'Health Ping', method: 'GET', url: 'https://example.com/health', headers: [], body: '', allowPrivateNetwork: false },
      });
      expect(reqRes.status()).toBe(201);
      const restId = (await reqRes.json()).id as string;

      // Style allowlist validation -> 400.
      expect(
        (await request.post('/api/docs', { headers: headersA, data: { title: 'Bad Size', fontSize: 'huge' } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/docs', { headers: headersA, data: { title: 'Bad Align', textAlign: 'diagonal' } })).status(),
      ).toBe(400);
      expect(
        (await request.post('/api/docs', { headers: headersA, data: { title: 'Bad Color', textColor: '#ff0000' } })).status(),
      ).toBe(400);

      // Create styled doc with tags and link.
      const createDocRes = await request.post('/api/docs', {
        headers: headersA,
        data: {
          title: 'API Secret Notes',
          body: 'Top-secret-body-text-must-not-appear-in-audit',
          tags: ['auth', 'runbook'],
          fontSize: 'lg',
          textAlign: 'center',
          textColor: 'emerald',
          isPinned: true,
          links: [{ kind: 'rest', requestId: restId }],
        },
      });
      expect(createDocRes.status()).toBe(201);
      const doc = (await createDocRes.json()) as {
        id: string;
        fontSize: string;
        textAlign: string;
        textColor: string;
        isPinned: boolean;
        links: Array<{ kind: string; requestId: string; name: string }>;
      };
      expect(doc.fontSize).toBe('lg');
      expect(doc.textAlign).toBe('center');
      expect(doc.textColor).toBe('emerald');
      expect(doc.isPinned).toBe(true);
      expect(doc.links[0]?.name).toBe('Health Ping');

      // Cross-user 404 on doc and linking another user's request.
      expect((await request.get(`/api/docs/${doc.id}`, { headers: headersB })).status()).toBe(404);
      expect((await request.patch(`/api/docs/${doc.id}`, { headers: headersB, data: { title: 'Hack' } })).status()).toBe(404);
      expect((await request.delete(`/api/docs/${doc.id}`, { headers: headersB })).status()).toBe(404);
      expect(
        (await request.post('/api/docs', {
          headers: headersB,
          data: { title: 'Steal Link', links: [{ kind: 'rest', requestId: restId }] },
        })).status(),
      ).toBe(404);

      // Duplicate doc.
      const dupRes = await request.post(`/api/docs/${doc.id}/duplicate`, { headers: headersA });
      expect(dupRes.status()).toBe(201);
      const dup = (await dupRes.json()) as { id: string; title: string; fontSize: string; textColor: string; isPinned: boolean };
      expect(dup.title).toBe('API Secret Notes (copy)');
      expect(dup.fontSize).toBe('lg');
      expect(dup.textColor).toBe('emerald');
      expect(dup.isPinned).toBe(false);

      // Search & tag filter.
      const filtered = (await (await request.get('/api/docs?q=secret&tag=auth&sort=title', { headers: headersA })).json()) as {
        items: Array<{ id: string }>;
      };
      expect(filtered.items.length).toBe(2);

      // Patch doc.
      const patchRes = await request.patch(`/api/docs/${doc.id}`, {
        headers: headersA,
        data: { title: 'API Notes Updated', textAlign: 'right', textColor: 'sky' },
      });
      expect(patchRes.status()).toBe(200);
      const patched = (await patchRes.json()) as { title: string; textAlign: string; textColor: string };
      expect(patched.title).toBe('API Notes Updated');
      expect(patched.textAlign).toBe('right');
      expect(patched.textColor).toBe('sky');

      // Audit logs metadata only (never doc body).
      const auditText = await (await request.get('/api/admin/audit?action=doc.created&limit=10', { headers: adminHeaders })).text();
      expect(auditText).toContain('doc.created');
      expect(auditText).not.toContain('Top-secret-body-text-must-not-appear-in-audit');

      // Delete both docs.
      expect((await request.delete(`/api/docs/${dup.id}`, { headers: headersA })).status()).toBe(200);
      expect((await request.delete(`/api/docs/${doc.id}`, { headers: headersA })).status()).toBe(200);

      // Feature revocation -> 403.
      await request.put(`/api/admin/users/${userAId}/features`, {
        headers: adminHeaders,
        data: { features: ['workbench'] },
      });
      const revokedToken = await getTokenFor(request, userAName, password);
      expect((await request.get('/api/docs', { headers: { Authorization: `Bearer ${revokedToken}` } })).status()).toBe(403);
    } finally {
      await request.delete(`/api/admin/users/${userAId}`, { headers: adminHeaders });
      await request.delete(`/api/admin/users/${userBId}`, { headers: adminHeaders });
    }
  });
});
