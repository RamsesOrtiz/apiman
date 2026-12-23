import process from 'node:process';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { TEST_SERVER_BASE_URL, TEST_SERVER_HEALTH_URL, getValidToken, testServerPortSuffix } from './support';

test.describe('Proxy Security API', () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'Database-mutating API specs are skipped against external servers unless PLAYWRIGHT_ALLOW_DB_MUTATION=1.');

  test('SEC-01 to SEC-05: SSRF metadata, private network gating, and CRLF injection are blocked', async ({
    request,
  }) => {
    const checks: Array<{
      check: string;
      target: string;
      expectedStatus: number;
      actualStatus: number;
      responseBody: string;
    }> = [];
    let failure: string | undefined;

    async function recordCheck(
      check: string,
      target: string,
      response: Awaited<ReturnType<APIRequestContext['post']>>,
      expectedStatus: number,
    ): Promise<void> {
      checks.push({
        check,
        target,
        expectedStatus,
        actualStatus: response.status(),
        responseBody: await response.text(),
      });
      expect(checks.at(-1)?.actualStatus, `${check} status`).toBe(expectedStatus);
    }

    try {
      const token = await getValidToken(request);
      const authHeaders = { Authorization: `Bearer ${token}` };

      const metaIpv4 = await request.post('/api/execute', {
        headers: authHeaders,
        data: {
          method: 'GET',
          url: 'http://169.254.169.254/latest/meta-data',
          allowPrivateNetwork: true,
        },
      });
      await recordCheck('SEC-01 IPv4 cloud metadata is blocked', 'http://169.254.169.254/latest/meta-data', metaIpv4, 403);

      const metaIpv6Mapped = await request.post('/api/execute', {
        headers: authHeaders,
        data: {
          method: 'GET',
          url: 'http://[::ffff:169.254.169.254]/',
          allowPrivateNetwork: true,
        },
      });
      await recordCheck('SEC-02 IPv4-mapped IPv6 cloud metadata is blocked', 'http://[::ffff:169.254.169.254]/', metaIpv6Mapped, 403);

      const privateDefault = await request.post('/api/execute', {
        headers: authHeaders,
        data: {
          method: 'GET',
          url: TEST_SERVER_HEALTH_URL,
        },
      });
      await recordCheck('SEC-03 private IPv4 is blocked by default', TEST_SERVER_HEALTH_URL, privateDefault, 403);

      const privateIpv6Default = await request.post('/api/execute', {
        headers: authHeaders,
        data: {
          method: 'GET',
          url: `http://[::ffff:127.0.0.1]${testServerPortSuffix}/api/health`,
        },
      });
      await recordCheck('SEC-04 IPv4-mapped IPv6 loopback is blocked by default', `http://[::ffff:127.0.0.1]${testServerPortSuffix}/api/health`, privateIpv6Default, 403);

      const crlfHeader = await request.post('/api/execute', {
        headers: authHeaders,
        data: {
          method: 'GET',
          url: 'https://example.com',
          headers: { 'X-Test': 'bad\r\nvalue' },
        },
      });
      await recordCheck('SEC-05 CRLF header injection is rejected', 'https://example.com', crlfHeader, 400);
    } catch (error) {
      failure = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      throw error;
    } finally {
      await test.info().attach('error-context.json', {
        body: Buffer.from(JSON.stringify({
          test: test.info().title,
          retry: test.info().retry,
          baseURL: TEST_SERVER_BASE_URL,
          checks,
          failure: failure ?? null,
          troubleshooting: [
            'Compare actualStatus with expectedStatus to identify the first failing security check.',
            'A connection or resolution error before a check is recorded can indicate local test-server readiness or IPv6/DNS behavior.',
            'Compare this attachment across attempts in the Playwright HTML report to see whether the same check is intermittent.',
          ],
        }, null, 2)),
        contentType: 'application/json',
      });
    }
  });
});
