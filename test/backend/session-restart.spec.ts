import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { test, expect, request as apiRequest, type APIRequestContext } from '@playwright/test';

const dbDirectory = path.resolve(process.cwd(), 'tmp', 'playwright');
const dbPath = path.join(dbDirectory, 'restart-session.db');

async function startServer(port: number, databasePath: string, environment: Record<string, string> = {}): Promise<ChildProcess> {
  const baseURL = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server/dist/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', APIMAN_DB_PATH: databasePath, APIMAN_USERS_IMPORT: 'off', PROXY_AUTH_USER: 'restartadmin', PROXY_AUTH_PASSWORD: 'restart-admin-password', PROXY_TOKEN_SECRET: 'restart-session-test-secret-at-least-32-chars', ...environment },
    stdio: 'ignore',
  });
  const startedAt = Date.now();
  while (Date.now() - startedAt < 10_000) {
    if (child.exitCode !== null) throw new Error(`Restart test server exited with code ${child.exitCode}.`);
    try { const response = await fetch(`${baseURL}/api/health`); if (response.ok) return child; } catch { /* Server is still starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill('SIGTERM');
  throw new Error('Restart test server did not become ready.');
}

async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
}

test('AUTH-RESTART: database session survives a server restart', async () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'This test starts a dedicated local database server.');
  const probe = net.createServer();
  try { await new Promise<void>((resolve, reject) => probe.once('error', reject).listen(3096, '127.0.0.1', resolve)); }
  catch { test.skip(true, 'Port 3096 is already in use; refusing to touch a pre-existing server.'); return; }
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  mkdirSync(dbDirectory, { recursive: true });
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${dbPath}${suffix}`, { force: true });
  let child: ChildProcess | undefined;
  let context: APIRequestContext | undefined;
  try {
    child = await startServer(3096, 'tmp/playwright/restart-session.db');
    context = await apiRequest.newContext({ baseURL: 'http://127.0.0.1:3096' });
    const uiHeaders = { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' };
    const login = await context.post('/api/auth/session', { headers: uiHeaders, data: { username: 'restartadmin', password: 'restart-admin-password' } });
    expect(login.status()).toBe(200);
    await stopServer(child); child = undefined;
    child = await startServer(3096, 'tmp/playwright/restart-session.db');
    const session = await context.get('/api/auth/session', { headers: { 'X-Apiman-Client': 'local-ui' } });
    expect(session.status()).toBe(200);
    expect((await session.json()).authenticated).toBe(true);
  } finally {
    if (child) await stopServer(child);
    if (context) await context.dispose();
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try { rmSync(`${dbPath}${suffix}`, { force: true }); } catch { /* Cleanup must not mask the test result. */ }
    }
  }
});

test('AUTH-IMPORT: local users are imported once and then SQLite is authoritative', async () => {
  test.skip(process.env.PLAYWRIGHT_EXTERNAL_SERVER === '1', 'This test starts a dedicated local database server.');
  const port = 3095;
  const fixturePath = path.join(dbDirectory, 'users-import.json');
  const importDbPath = path.join(dbDirectory, 'users-import.db');
  const probe = net.createServer();
  try { await new Promise<void>((resolve, reject) => probe.once('error', reject).listen(port, '127.0.0.1', resolve)); }
  catch { test.skip(true, 'Port 3095 is already in use; refusing to touch a pre-existing server.'); return; }
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  mkdirSync(dbDirectory, { recursive: true });
  writeFileSync(fixturePath, JSON.stringify([{ username: 'importeduser', displayName: 'Imported User', password: 'import-password-123', roles: ['user'] }]));
  let child: ChildProcess | undefined; let context: APIRequestContext | undefined;
  try {
    child = await startServer(port, 'tmp/playwright/users-import.db', { APIMAN_USERS_IMPORT: 'on', APIMAN_USERS_FILE: 'tmp/playwright/users-import.json' });
    context = await apiRequest.newContext({ baseURL: `http://127.0.0.1:${port}` });
    const uiHeaders = { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' };
    const login = await context.post('/api/auth/session', { headers: uiHeaders, data: { username: 'importeduser', password: 'import-password-123' } });
    expect(login.status()).toBe(200);
    await stopServer(child); child = undefined;
    rmSync(fixturePath, { force: true });
    child = await startServer(port, 'tmp/playwright/users-import.db', { APIMAN_USERS_IMPORT: 'on', APIMAN_USERS_FILE: 'tmp/playwright/users-import.json' });
    const session = await context.get('/api/auth/session', { headers: { 'X-Apiman-Client': 'local-ui' } });
    expect((await session.json()).authenticated).toBe(true);
    const token = await context.post('/api/auth/token', { data: { username: 'importeduser', password: 'import-password-123' } });
    expect(token.status()).toBe(200);
  } finally {
    if (child) await stopServer(child);
    if (context) await context.dispose();
    rmSync(fixturePath, { force: true });
    for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${importDbPath}${suffix}`, { force: true });
  }
});
