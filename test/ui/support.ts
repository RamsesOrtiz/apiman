import { expect, test, type Page } from '@playwright/test';
import { uiConfig } from './config';

const createdWorkerAdmins = new Set<number>();

/** Returns an isolated admin account for the current Playwright worker slot (`uiadmin` on worker 0, `uiadmin-w<N>` on workers 1+). */
export async function getWorkerAdmin(page: Page): Promise<{ username: string; password: string; name: string }> {
  const index = test.info().parallelIndex;
  const admin = uiConfig.admin;
  if (index === 0) return { username: admin.username, password: admin.password, name: admin.username };

  const username = `${admin.username}-w${index}`;
  const password = admin.password;
  if (!createdWorkerAdmins.has(index)) {
    const login = await page.request.post('/api/auth/session', {
      headers: uiConfig.uiHeaders,
      data: { username: admin.username, password: admin.password },
    });
    expect(login.status(), `bootstrap admin login failed: ${await login.text()}`).toBe(200);
    const created = await page.request.post('/api/admin/users', {
      headers: uiConfig.uiHeaders,
      data: { username, email: `${username}@example.com`, displayName: username, password, role: 'admin' },
    });
    if (created.status() !== 201 && created.status() !== 409) {
      expect(created.status(), `create worker admin failed: ${await created.text()}`).toBe(201);
    }
    await page.request.post('/api/auth/logout', { headers: uiConfig.uiHeaders });
    await page.context().clearCookies();
    createdWorkerAdmins.add(index);
  }
  return { username, password, name: username };
}
