import process from 'node:process';
import { defineConfig } from '@playwright/test';

// Only an environment variable explicitly set by the invoking process may
// redirect the suite to an external server. A PLAYWRIGHT_BASE_URL in .env
// must not silently replace the isolated smoke-test server.
const explicitBaseURL = process.env.PLAYWRIGHT_BASE_URL?.trim();

try {
  process.loadEnvFile('.env');
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') {
    throw error;
  }
}

const defaultTestBaseURL = 'http://127.0.0.1:3097';
const useIsolatedServer = process.env.PLAYWRIGHT_USE_ISOLATED_SERVER === '1';
const configuredBaseURL = useIsolatedServer ? undefined : explicitBaseURL;
const baseURL = configuredBaseURL || defaultTestBaseURL;
const parsedBaseURL = new URL(baseURL);
const isLoopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsedBaseURL.hostname);

if (parsedBaseURL.protocol !== 'http:' || !isLoopback) {
  throw new Error('Playwright API smoke tests may only target an HTTP loopback server.');
}

if (configuredBaseURL) {
  process.env.PLAYWRIGHT_BASE_URL = baseURL;
} else {
  process.env.PLAYWRIGHT_USE_ISOLATED_SERVER = '1';
}

const testUser = process.env.PLAYWRIGHT_AUTH_USER ?? process.env.PROXY_AUTH_USER ?? 'testadmin';
const testPassword =
  process.env.PLAYWRIGHT_AUTH_PASSWORD ?? process.env.PROXY_AUTH_PASSWORD ?? 'test-password-123';
const tokenTtlSeconds =
  process.env.PLAYWRIGHT_TOKEN_TTL_SECONDS ?? process.env.PROXY_TOKEN_TTL_SECONDS ?? '3600';
const startTestServer = !configuredBaseURL;
if (configuredBaseURL && process.env.PLAYWRIGHT_ALLOW_DB_MUTATION !== '1') process.env.PLAYWRIGHT_EXTERNAL_SERVER = '1';

export default defineConfig({
  testDir: './test',
  fullyParallel: false,
  // Keep test output separate from the HTML report so report generation does
  // not clear the report or any per-test output.
  outputDir: './test-results/artifacts',
  preserveOutput: 'failures-only',
  reporter: [
    ['list'],
    ['html', { outputFolder: 'test-results/html', open: 'never' }],
  ],
  globalSetup: './test/global-setup.ts',
  globalTeardown: './test/global-teardown.ts',
  projects: [{
    name: 'api',
    testDir: './test',
    use: { baseURL },
    ...(startTestServer && {
      webServer: {
      command: 'npm --prefix server run build && node server/dist/index.js',
      url: new URL('/api/health', baseURL).toString(),
      reuseExistingServer: false,
      env: {
        PORT: parsedBaseURL.port || '80',
        HOST: parsedBaseURL.hostname,
        PROXY_AUTH_USER: testUser,
        PROXY_AUTH_PASSWORD: testPassword,
        PROXY_TOKEN_SECRET:
          process.env.PLAYWRIGHT_TOKEN_SECRET ??
          'playwright-test-secret-at-least-32-chars!',
        PROXY_TOKEN_TTL_SECONDS: tokenTtlSeconds,
        APIMAN_DB_PATH: 'tmp/playwright/apiman-test.db',
        APIMAN_USERS_IMPORT: 'off',
        APIMAN_HISTORY_LIMIT: '10',
        APIMAN_HISTORY_MAX_BODY_BYTES: '16',
      },
      },
    }),
  }],
});
