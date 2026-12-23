import http from 'node:http';
import process from 'node:process';
import { expect, test } from '@playwright/test';
import { TEST_SERVER_HEALTH_URL, getValidToken } from './support';

test.describe('Proxy Execution & Validation API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers unless PLAYWRIGHT_ALLOW_DB_MUTATION=1.');

  test('PROXY-01: POST /api/execute with valid Bearer token returns 200 {"ok":true}', async ({ request }) => {
    const token = await getValidToken(request);
    const res = await request.post('/api/execute', {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        method: 'GET',
        url: TEST_SERVER_HEALTH_URL,
        allowPrivateNetwork: true,
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.status).toBe(200);
    expect(body.body).toBe('{"ok":true}');
    expect(body.timeMs).toBeGreaterThanOrEqual(0);
    expect(body.sizeBytes).toBe(11);
  });

  test('METHOD-01: Proxy forwards POST, PUT, and DELETE requests with headers and body', async ({ request }) => {
    const token = await getValidToken(request);

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            method: req.method,
            customHeader: req.headers['x-custom-test'],
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind local echo server');
    }
    const targetUrl = `http://127.0.0.1:${address.port}/echo`;

    try {
      for (const method of ['POST', 'PUT', 'DELETE'] as const) {
        const payload = JSON.stringify({ action: method.toLowerCase() });
        const res = await request.post('/api/execute', {
          headers: { Authorization: `Bearer ${token}` },
          data: {
            method,
            url: targetUrl,
            allowPrivateNetwork: true,
            headers: {
              'Content-Type': 'application/json',
              'X-Custom-Test': 'apiman-smoke',
            },
            body: payload,
          },
        });
        expect(res.status()).toBe(200);
        const proxyResult = await res.json();
        expect(proxyResult.status).toBe(200);
        const echoed = JSON.parse(proxyResult.body);
        expect(echoed).toEqual({
          method,
          customHeader: 'apiman-smoke',
          body: payload,
        });
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('METHOD-02: Proxy forwards PATCH, HEAD, and OPTIONS requests', async ({ request }) => {
    const token = await getValidToken(request);
    const server = http.createServer((req, res) => {
      res.setHeader('X-Echo-Method', req.method ?? '');
      if (req.method === 'OPTIONS') {
        res.setHeader('Allow', 'GET, HEAD, OPTIONS');
      }
      res.statusCode = 204;
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind local method-check server');
    }

    try {
      for (const method of ['PATCH', 'HEAD', 'OPTIONS'] as const) {
        const res = await request.post('/api/execute', {
          headers: { Authorization: `Bearer ${token}` },
          data: {
            method,
            url: `http://127.0.0.1:${address.port}/method-check`,
            allowPrivateNetwork: true,
          },
        });
        expect(res.status()).toBe(200);
        const result = await res.json();
        expect(result.status).toBe(204);
        expect(result.headers['x-echo-method']).toBe(method);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('VAL-01 & VAL-02: Unsupported method and disallowed protocol return 400', async ({ request }) => {
    const token = await getValidToken(request);

    const badMethod = await request.post('/api/execute', {
      headers: { Authorization: `Bearer ${token}` },
      data: { method: 'TRACE', url: 'https://example.com' },
    });
    expect(badMethod.status()).toBe(400);

    const badProtocol = await request.post('/api/execute', {
      headers: { Authorization: `Bearer ${token}` },
      data: { method: 'GET', url: 'file:///etc/passwd' },
    });
    expect(badProtocol.status()).toBe(400);
  });
});
