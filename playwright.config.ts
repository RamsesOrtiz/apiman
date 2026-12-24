import process from 'node:process';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { uiConfig } from './test/ui/config';

const root = process.cwd();
const scope = process.env.APIMAN_TEST_SCOPE ?? 'all';

// Only an environment variable explicitly set by the invoking process may
// redirect API tests to an external server. A PLAYWRIGHT_BASE_URL in .env
// must not silently replace the isolated smoke-test server.
const explicitBaseURL = process.env.PLAYWRIGHT_BASE_URL?.trim();
try {
  process.loadEnvFile('.env');
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
}

const defaultTestBaseURL = 'http://127.0.0.1:3097';
const useIsolatedServer = process.env.PLAYWRIGHT_USE_ISOLATED_SERVER === '1';
const configuredBaseURL = scope === 'ui' || useIsolatedServer ? undefined : explicitBaseURL;
const apiBaseURL = configuredBaseURL || defaultTestBaseURL;
const parsedApiBaseURL = new URL(apiBaseURL);
const isLoopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsedApiBaseURL.hostname);
if (parsedApiBaseURL.protocol !== 'http:' || !isLoopback) {
  throw new Error('Playwright API smoke tests may only target an HTTP loopback server.');
}

if (configuredBaseURL) {
  process.env.PLAYWRIGHT_BASE_URL = apiBaseURL;
} else {
  process.env.PLAYWRIGHT_USE_ISOLATED_SERVER = '1';
}

const testUser = process.env.PLAYWRIGHT_AUTH_USER ?? process.env.PROXY_AUTH_USER ?? 'testadmin';
const testPassword = process.env.PLAYWRIGHT_AUTH_PASSWORD ?? process.env.PROXY_AUTH_PASSWORD ?? 'test-password-123';
const tokenTtlSeconds = process.env.PLAYWRIGHT_TOKEN_TTL_SECONDS ?? process.env.PROXY_TOKEN_TTL_SECONDS ?? '3600';
const startApiServer = !configuredBaseURL;
if (configuredBaseURL && process.env.PLAYWRIGHT_ALLOW_DB_MUTATION !== '1') {
  process.env.PLAYWRIGHT_EXTERNAL_SERVER = '1';
}

const uiDbPath = path.join(root, 'tmp/playwright/ui', `apiman-ui-${process.pid}.db`);
mkdirSync(path.dirname(uiDbPath), { recursive: true });
const reportFolder = scope === 'api'
  ? path.join('api', 'html-report')
  : scope === 'ui'
    ? path.join('ui', 'html-report')
    : 'combined-html-report';

export default defineConfig({
  testDir: './test',
  fullyParallel: false,
  workers: 1,
  outputDir: './test-results/api/artifacts',
  preserveOutput: 'failures-only',
  reporter: [
    ['list'],
    ['html', { outputFolder: path.join('test-results', reportFolder), open: 'never' }],
  ],
  globalSetup: './test/global-setup.ts',
  globalTeardown: './test/global-teardown.ts',
  projects: [
    {
      name: 'api',
      testDir: './test',
      testMatch: 'backend/**/*.spec.ts',
      outputDir: './test-results/api/artifacts',
      use: { baseURL: apiBaseURL },
      ...(startApiServer && {
        webServer: {
          command: 'npm --prefix server run build && node server/dist/index.js',
          url: new URL('/api/health', apiBaseURL).toString(),
          reuseExistingServer: false,
          env: {
            PORT: parsedApiBaseURL.port || '80',
            HOST: parsedApiBaseURL.hostname,
            PROXY_AUTH_USER: testUser,
            PROXY_AUTH_PASSWORD: testPassword,
            PROXY_TOKEN_SECRET:
              process.env.PLAYWRIGHT_TOKEN_SECRET ?? 'playwright-test-secret-at-least-32-chars!',
            APIMAN_DATA_KEY:
              process.env.APIMAN_DATA_KEY ?? 'playwright-data-key-at-least-32-chars-long!',
            PROXY_TOKEN_TTL_SECONDS: tokenTtlSeconds,
            APIMAN_DB_PATH: 'tmp/playwright/apiman-test.db',
            APIMAN_USERS_IMPORT: 'off',
            APIMAN_HISTORY_LIMIT: '10',
            APIMAN_HISTORY_MAX_BODY_BYTES: '16',
          },
        },
      }),
    },
    {
      name: 'ui',
      testDir: './test/ui',
      testMatch: '**/*.spec.ts',
      outputDir: './test-results/ui/artifacts',
      use: { baseURL: uiConfig.baseUrl, browserName: 'chromium', screenshot: 'only-on-failure' },
      webServer: [
        {
          command: 'npm --prefix server run dev',
          url: uiConfig.healthUrl(),
          reuseExistingServer: false,
          timeout: 120_000,
          env: {
            HOST: uiConfig.apiHost,
            PORT: uiConfig.apiPort,
            PROXY_AUTH_USER: uiConfig.admin.username,
            PROXY_AUTH_PASSWORD: uiConfig.admin.password,
            PROXY_TOKEN_SECRET: 'ui-playwright-test-secret-at-least-32-chars',
            APIMAN_DATA_KEY: 'ui-playwright-data-key-at-least-32-chars-long!',
            APIMAN_DB_PATH: uiDbPath,
            APIMAN_USERS_IMPORT: 'off',
            APIMAN_RUNNER_MAX_REQUESTS: String(uiConfig.maxRunnerRequests),
          },
        },
        {
          command: `npm --prefix client run dev -- --config vite.ui.config.ts --host ${uiConfig.baseHost} --port ${uiConfig.basePort} --strictPort`,
          url: uiConfig.baseUrl,
          reuseExistingServer: false,
          timeout: 120_000,
        },
      ],
    },
  ],
});
