import { expect, type Page, type TestInfo } from '@playwright/test';

export const ADMIN = { username: 'uiadmin', password: 'ui-admin-password-123', name: 'uiadmin' };
export const USER_PASSWORD = 'regular-user-password-123';

export async function signIn(page: Page, username = ADMIN.username, password = ADMIN.password) {
  await page.getByRole('textbox', { name: 'Username' }).fill(username);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: new RegExp(username, 'i') })).toBeVisible();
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
  const button = page.getByRole('button', { name: /uiadmin|ui regular/i }).first();
  await button.click();
}
