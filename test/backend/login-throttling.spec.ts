import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { expect, request as apiRequest, test, type APIRequestContext } from '@playwright/test';

const dbDirectory = path.resolve(process.cwd(), 'tmp', 'playwright');
const dbRelativePath = 'tmp/playwright/login-throttle.db';
const dbPath = path.join(dbDirectory, 'login-throttle.db');
const uiHeaders = {
  Origin: 'http://127.0.0.1:5173',
  'X-Apiman-Client': 'local-ui',
};

async function startServer(port: number, environment: Record<string, string> = {}): Promise<ChildProcess> {
  const baseURL = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/dist/index.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      APIMAN_DB_PATH: dbRelativePath,
      APIMAN_USERS_IMPORT: 'off',
      PROXY_AUTH_USER: 'throttleadmin',
      PROXY_AUTH_PASSWORD: 'throttle-admin-password',
      PROXY_TOKEN_SECRET: 'login-throttle-test-secret-at-least-32-chars',
      ...environment,
    },
    stdio: 'ignore',
  });
  const startedAt = Date.now();
  while (Date.now() - startedAt < 10_000) {
    if (child.exitCode !== null) throw new Error(`Throttle test server exited with code ${child.exitCode}.`);
    try {
      const response = await fetch(`${baseURL}/api/health`);
      if (response.ok) return child;
    } catch {
      /* Server is still starting. */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill('SIGTERM');
  throw new Error('Throttle test server did not become ready.');
}

async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
}

async function ensurePortFree(port: number): Promise<boolean> {
  const probe = net.createServer();
  try {
    await new Promise<void>((resolve, reject) => probe.once('error', reject).listen(port, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    return true;
  } catch {
    return false;
  }
}

function cleanupDbFiles(): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try {
      rmSync(`${dbPath}${suffix}`, { force: true });
    } catch {
      /* Cleanup must not mask the test result. */
    }
  }
}

async function getFreePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve, reject) => probe.once('error', reject).listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  if (!address || typeof address === 'string') throw new Error('Could not allocate ephemeral port.');
  return address.port;
}

test('AUTH-THROTTLE: persistent SQLite throttling survives restarts, ignores spoofed X-Forwarded-For, and clears on success', async () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'This test starts a dedicated local database server.');
  const port = await getFreePort();

  mkdirSync(dbDirectory, { recursive: true });
  cleanupDbFiles();

  let child: ChildProcess | undefined;
  let context: APIRequestContext | undefined;
  try {
    child = await startServer(port, { APIMAN_TRUST_PROXY: 'false' });
    context = await apiRequest.newContext({ baseURL: `http://127.0.0.1:${port}` });

    // 1. Five failures with rotating X-Forwarded-For still hit the limit (header ignored when APIMAN_TRUST_PROXY is false).
    const spoofedUser = `spoofcheck${Date.now()}`;
    let firstError = '';
    for (let i = 0; i < 5; i += 1) {
      const attempt = await context.post('/api/auth/session', {
        headers: { ...uiHeaders, 'X-Forwarded-For': `10.0.0.${i + 1}` },
        data: { username: spoofedUser, password: 'wrong-password' },
      });
      expect(attempt.status()).toBe(401);
      const payload = (await attempt.json()) as { error: string };
      if (i === 0) firstError = payload.error;
      else expect(payload.error).toBe(firstError);
    }

    const blocked = await context.post('/api/auth/session', {
      headers: { ...uiHeaders, 'X-Forwarded-For': '10.0.0.99' },
      data: { username: spoofedUser, password: 'wrong-password' },
    });
    expect(blocked.status()).toBe(429);
    const retryAfter = Number(blocked.headers()['retry-after']);
    expect(Number.isFinite(retryAfter) && retryAfter > 0).toBe(true);

    // 2. Also blocked on /api/auth/token with the same Retry-After behavior.
    const blockedToken = await context.post('/api/auth/token', {
      headers: { 'X-Forwarded-For': '10.0.0.100' },
      data: { username: spoofedUser, password: 'wrong-password' },
    });
    expect(blockedToken.status()).toBe(429);
    expect(Number(blockedToken.headers()['retry-after'])).toBeGreaterThan(0);

    // 3. Throttle state persists across a full server restart.
    await stopServer(child);
    child = undefined;
    child = await startServer(port, { APIMAN_TRUST_PROXY: 'false' });

    const stillBlocked = await context.post('/api/auth/session', {
      headers: uiHeaders,
      data: { username: spoofedUser, password: 'wrong-password' },
    });
    expect(stillBlocked.status()).toBe(429);
    expect(Number(stillBlocked.headers()['retry-after'])).toBeGreaterThan(0);

    // 4. Valid login clears per-user failure counters (4 failures -> 1 success -> 1 failure returns 401, not 429).
    for (let i = 0; i < 4; i += 1) {
      const attempt = await context.post('/api/auth/token', {
        data: { username: 'throttleadmin', password: 'wrong-password' },
      });
      expect(attempt.status()).toBe(401);
    }
    const validLogin = await context.post('/api/auth/token', {
      data: { username: 'throttleadmin', password: 'throttle-admin-password' },
    });
    expect(validLogin.status()).toBe(200);

    const freshFailure = await context.post('/api/auth/token', {
      data: { username: 'throttleadmin', password: 'wrong-password' },
    });
    expect(freshFailure.status()).toBe(401);
  } finally {
    if (child) await stopServer(child);
    if (context) await context.dispose();
    cleanupDbFiles();
  }
});
