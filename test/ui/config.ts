import process from 'node:process';

try {
  process.loadEnvFile('.env');
} catch (error) {
  if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
}

function assertLoopbackHttpUrl(raw: string, name: string): string {
  const parsed = new URL(raw);
  const isLoopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'http:' || !isLoopback) {
    throw new Error(`${name} must be an HTTP loopback URL.`);
  }
  return raw.replace(/\/+$/, '');
}

const baseUrl = assertLoopbackHttpUrl(
  process.env.PLAYWRIGHT_UI_BASE_URL?.trim() || 'http://127.0.0.1:5173',
  'PLAYWRIGHT_UI_BASE_URL',
);
const apiUrl = assertLoopbackHttpUrl(
  process.env.PLAYWRIGHT_UI_API_URL?.trim() || 'http://127.0.0.1:3098',
  'PLAYWRIGHT_UI_API_URL',
);
const parsedBase = new URL(baseUrl);
const parsedApi = new URL(apiUrl);
const healthPath = process.env.PLAYWRIGHT_UI_HEALTH_PATH?.trim() || '/api/health';
const mockTargetUrl = (process.env.PLAYWRIGHT_UI_MOCK_TARGET_URL?.trim() || 'https://example.com').replace(/\/+$/, '');
const mockApiUrl = (process.env.PLAYWRIGHT_UI_MOCK_API_URL?.trim() || 'https://api.example.com').replace(/\/+$/, '');
const parsedRunnerMax = Number(process.env.PLAYWRIGHT_UI_MAX_RUNNER_REQUESTS);

export const uiConfig = {
  baseUrl,
  baseHost: parsedBase.hostname,
  basePort: parsedBase.port || '80',
  apiUrl,
  apiHost: parsedApi.hostname,
  apiPort: parsedApi.port || '80',
  healthPath,
  mockTargetUrl,
  mockApiUrl,
  maxRunnerRequests: Number.isFinite(parsedRunnerMax) && parsedRunnerMax > 0 ? Math.floor(parsedRunnerMax) : 10,
  admin: {
    username: process.env.PLAYWRIGHT_UI_ADMIN_USER?.trim() || 'uiadmin',
    password: process.env.PLAYWRIGHT_UI_ADMIN_PASSWORD || 'ui-admin-password-123',
  },
  regularPassword: process.env.PLAYWRIGHT_UI_REGULAR_PASSWORD || 'regular-user-password-123',
  uiHeaders: {
    Origin: baseUrl,
    'X-Apiman-Client': 'local-ui',
  },
  healthUrl(): string {
    return `${apiUrl}${healthPath.startsWith('/') ? healthPath : `/${healthPath}`}`;
  },
  mockUrl(path = ''): string {
    return `${mockTargetUrl}${path ? (path.startsWith('/') ? path : `/${path}`) : ''}`;
  },
  mockApi(path = ''): string {
    return `${mockApiUrl}${path ? (path.startsWith('/') ? path : `/${path}`) : ''}`;
  },
  apiEndpoint(path: string): string {
    return `${apiUrl}${path.startsWith('/') ? path : `/${path}`}`;
  },
} as const;
