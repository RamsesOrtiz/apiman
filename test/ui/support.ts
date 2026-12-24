import { expect, test, type Page, type TestInfo } from '@playwright/test';

export const ADMIN = { username: 'uiadmin', password: 'ui-admin-password-123', name: 'uiadmin' };
export const USER_PASSWORD = 'regular-user-password-123';
const UI_API_HEADERS = { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' };
const createdWorkerAdmins = new Set<number>();

/** Returns an isolated admin account for the current Playwright worker slot (`uiadmin` on worker 0, `uiadmin-w<N>` on workers 1+). */
export async function getWorkerAdmin(page: Page): Promise<{ username: string; password: string; name: string }> {
  const index = test.info().parallelIndex;
  if (index === 0) return ADMIN;

  const username = `${ADMIN.username}-w${index}`;
  const password = ADMIN.password;
  if (!createdWorkerAdmins.has(index)) {
    const login = await page.request.post('/api/auth/session', {
      headers: UI_API_HEADERS,
      data: { username: ADMIN.username, password: ADMIN.password },
    });
    expect(login.ok()).toBeTruthy();
    const created = await page.request.post('/api/admin/users', {
      headers: UI_API_HEADERS,
      data: { username, displayName: username, password, role: 'admin' },
    });
    if (created.status() !== 201 && created.status() !== 409) {
      expect(created.status()).toBe(201);
    }
    await page.request.post('/api/auth/logout', { headers: UI_API_HEADERS });
    await page.context().clearCookies();
    createdWorkerAdmins.add(index);
  }
  return { username, password, name: username };
}

export async function signIn(page: Page, username?: string, password?: string) {
  const account = username !== undefined && password !== undefined
    ? { username, password }
    : await getWorkerAdmin(page);
  await page.getByRole('textbox', { name: 'Username' }).fill(account.username);
  await page.getByRole('textbox', { name: 'Password' }).fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: new RegExp(account.username, 'i') })).toBeVisible();
}

export async function createUser(page: Page, testInfo: TestInfo, opts: { disabled?: boolean } = {}) {
  const username = `ui-${testInfo.workerIndex}-${testInfo.retry}-${testInfo.title.replace(/[^a-z0-9]/gi, '').slice(-10).toLowerCase()}`;
  const login = await page.request.post('/api/auth/session', {
    headers: { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' },
    data: { username: ADMIN.username, password: ADMIN.password },
  });
  expect(login.ok()).toBeTruthy();
  const created = await page.request.post('/api/admin/users', {
    headers: { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' },
    data: { username, displayName: 'UI Regular', password: USER_PASSWORD, role: 'user' },
  });
  expect(created.status()).toBe(201);
  const user = await created.json() as { id: string };
  if (opts.disabled) {
    const updated = await page.request.patch(`/api/admin/users/${user.id}`, {
      headers: { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' }, data: { isActive: false },
    });
    expect(updated.ok()).toBeTruthy();
  }
  await page.request.post('/api/auth/logout', {
    headers: { Origin: 'http://127.0.0.1:5173', 'X-Apiman-Client': 'local-ui' },
  });
  await page.context().clearCookies();
  return { username, password: USER_PASSWORD };
}

export async function openLogin(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
}

export async function openAccountMenu(page: Page) {
  await page.getByRole('button', { name: /Account menu for/i }).click();
}
