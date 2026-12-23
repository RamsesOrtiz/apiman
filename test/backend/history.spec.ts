import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { TEST_PASSWORD, TEST_SERVER_HEALTH_URL, TEST_USER, UI_HEADERS } from './support';

test.describe('Request History API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers unless PLAYWRIGHT_ALLOW_DB_MUTATION=1.');

  test('HISTORY-01: Cookie requests persist full history and support delete and clear', async ({ request }) => {
    const login = await request.post('/api/auth/session', { headers: UI_HEADERS, data: { username: TEST_USER, password: TEST_PASSWORD } });
    expect(login.status()).toBe(200);
    const send = await request.post('/api/execute', {
      headers: UI_HEADERS,
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
        headers: { 'X-History-Test': 'saved' },
        requestHeaders: [
          { key: 'X-History-Test', value: 'saved', enabled: true },
          { key: 'X-Off', value: 'kept', enabled: false },
        ],
        body: '',
        allowPrivateNetwork: true,
      },
    });
    expect(send.status()).toBe(200);
    const historyId = (await send.json()).historyId as string;
    expect(historyId).toMatch(/^[0-9a-f-]{36}$/i);

    const list = await request.get('/api/history', { headers: { 'X-Apiman-Client': 'local-ui' } });
    expect(list.status()).toBe(200);
    expect((await list.json()).some((row: { id: string }) => row.id === historyId)).toBe(true);

    const detail = await request.get(`/api/history/${historyId}`, { headers: { 'X-Apiman-Client': 'local-ui' } });
    const full = await detail.json();
    expect(full.headers).toEqual([
      { key: 'X-History-Test', value: 'saved', enabled: true },
      { key: 'X-Off', value: 'kept', enabled: false },
    ]);
    expect(full.allowPrivateNetwork).toBe(1);
    expect(full.response.body).toBe('{"ok":true}');

    expect((await request.delete(`/api/history/${historyId}`, { headers: UI_HEADERS })).status()).toBe(200);
    expect((await request.get(`/api/history/${historyId}`, { headers: { 'X-Apiman-Client': 'local-ui' } })).status()).toBe(404);
    expect((await request.delete('/api/history', { headers: UI_HEADERS })).status()).toBe(200);
  });

  test('HISTORY-02: History caps stored response bodies and enforces the per-user limit', async ({ request }) => {
    const login = await request.post('/api/auth/session', { headers: UI_HEADERS, data: { username: TEST_USER, password: TEST_PASSWORD } });
    expect(login.status()).toBe(200);
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('0123456789abcdefghijklmnopqrstuv');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Failed to bind history response server');

    try {
      for (let i = 0; i < 12; i += 1) {
        const result = await request.post('/api/execute', {
          headers: UI_HEADERS,
          data: { method: 'GET', url: `http://127.0.0.1:${address.port}/large`, allowPrivateNetwork: true },
        });
        expect(result.status()).toBe(200);
        if (i === 11) {
          const id = (await result.json()).historyId as string;
          const detail = await (await request.get(`/api/history/${id}`, { headers: { 'X-Apiman-Client': 'local-ui' } })).json();
          expect(detail.responseBodyTruncated).toBe(1);
          expect(Buffer.byteLength(detail.response.body)).toBe(16);
          expect(detail.responseSizeBytes).toBe(32);
        }
      }
      const list = await request.get('/api/history?limit=100', { headers: { 'X-Apiman-Client': 'local-ui' } });
      expect((await list.json()).length).toBe(10);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
