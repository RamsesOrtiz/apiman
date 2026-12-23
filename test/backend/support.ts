import { existsSync } from 'node:fs';
import process from 'node:process';
import { expect, type APIRequestContext } from '@playwright/test';

// Playwright may run test files in worker processes separate from its config loader.
// Load the same root .env here so test credentials match the server's credentials.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

export const TEST_USER =
  process.env.PLAYWRIGHT_AUTH_USER ??
  process.env.PROXY_AUTH_USER ??
  'testadmin';
export const TEST_PASSWORD =
  process.env.PLAYWRIGHT_AUTH_PASSWORD ??
  process.env.PROXY_AUTH_PASSWORD ??
  'test-password-123';
export const TOKEN_TTL_SECONDS = Number(
  process.env.PLAYWRIGHT_TOKEN_TTL_SECONDS ?? process.env.PROXY_TOKEN_TTL_SECONDS ?? '3600',
);
export const TEST_SERVER_BASE_URL = process.env.PLAYWRIGHT_USE_ISOLATED_SERVER === '1'
  ? 'http://127.0.0.1:3097'
  : process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3097';
const testServerPort = new URL(TEST_SERVER_BASE_URL).port;
export const testServerPortSuffix = testServerPort ? `:${testServerPort}` : '';
export const TEST_SERVER_HEALTH_URL = new URL('/api/health', TEST_SERVER_BASE_URL).toString();
export const UI_HEADERS = {
  Origin: 'http://127.0.0.1:5173',
  'X-Apiman-Client': 'local-ui',
};

export async function getValidToken(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/auth/token', {
    data: { username: TEST_USER, password: TEST_PASSWORD },
  });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.tokenType).toBe('Bearer');
  expect(body.expiresIn).toBe(TOKEN_TTL_SECONDS);
  expect(typeof body.token).toBe('string');
  return body.token;
}

export async function getTokenFor(request: APIRequestContext, username: string, password: string): Promise<string> {
  const res = await request.post('/api/auth/token', { data: { username, password } });
  expect(res.status()).toBe(200);
  return (await res.json()).token as string;
}
