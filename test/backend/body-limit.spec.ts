import process from 'node:process';
import { expect, test } from '@playwright/test';
import { getValidToken } from './support';

test.describe('Authenticated API body limits', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers.');

  test('LIMIT-01: rejects oversized JSON payloads with 413 on representative authenticated routes', async ({
    request,
  }) => {
    const token = await getValidToken(request);
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Connection: 'close' };
    const oversized = JSON.stringify({ payload: 'x'.repeat(300 * 1024) });

    for (const [method, url] of [
      ['PATCH', '/api/account/theme'],
      ['POST', '/api/environments'],
      ['POST', '/api/tickets'],
      ['DELETE', '/api/tickets/nonexistent-id'],
      ['POST', '/api/admin/users'],
      ['POST', '/api/docs'],
      ['POST', '/api/soap/wsdl'],
    ] as const) {
      const res = await request.fetch(url, { method, headers, data: oversized });
      expect(res.status(), `${method} ${url}`).toBe(413);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toMatch(/maximum allowed size/i);
    }
  });
});
