import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-manage-feature-access-and-gate-tabs-for-restricted-users', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  const stamp = Date.now();
  const restrictedUser = `fauser${stamp}`;
  const restrictedPass = 'restricted-pass-123';

  // Admin creates a regular user via API inside browser context.
  const createStatus = await page.evaluate(
    async ({ username, password }) => {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ username, displayName: username, password, role: 'user' }),
      });
      const body = (await res.json()) as { id?: string };
      return { status: res.status, id: body.id ?? '' };
    },
    { username: restrictedUser, password: restrictedPass },
  );
  expect(createStatus.status).toBe(201);

  try {
    // Open Feature Access dialog and revoke Workbench for the new user.
    await page.getByRole('button', { name: /Account menu for/i }).click();
    await page.getByRole('menuitem', { name: 'Feature Access' }).click();

    const dialog = page.getByRole('dialog', { name: 'Feature Access' });
    await expect(dialog).toBeVisible();

    // Filter button narrows the list to the new user.
    await dialog.getByRole('button', { name: 'Filter' }).click();
    await dialog.getByRole('searchbox', { name: 'Filter users in feature access' }).fill(restrictedUser);

    const userSection = dialog.getByRole('region', { name: `Feature access for ${restrictedUser}` });
    await userSection.getByRole('checkbox', { name: `Workbench access for ${restrictedUser}` }).uncheck();
    await userSection.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByText(/Active sessions were revoked/i)).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();

    // Sign out admin and sign in as restricted user.
    await page.getByRole('button', { name: /Account menu for/i }).click();
    await page.getByRole('menuitem', { name: 'Log out' }).click();

    const unauthorizedWorkbenchCalls: string[] = [];
    page.on('response', (res) => {
      if (res.status() === 403 && /\/api\/(workspaces|history|environments)/.test(res.url())) {
        unauthorizedWorkbenchCalls.push(res.url());
      }
    });

    await signIn(page, restrictedUser, restrictedPass);

    // Restricted user lands on Compare, does NOT see Workbench tab or sidebar rail toggle.
    const nav = page.getByRole('navigation', { name: 'Workspace view' });
    await expect(nav.getByRole('button', { name: 'Workbench' })).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Compare' })).toHaveAttribute('aria-pressed', 'true');
    await expect(nav.getByRole('button', { name: 'Web Token' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Hide request sidebar|Show request sidebar/i })).toHaveCount(0);
    expect(unauthorizedWorkbenchCalls).toHaveLength(0);

    // Sign back in as admin and revoke ALL features for the user to verify zero-feature empty state.
    await page.getByRole('button', { name: /Account menu for/i }).click();
    await page.getByRole('menuitem', { name: 'Log out' }).click();
    await signIn(page);

    await page.evaluate(async (userId) => {
      await fetch(`/api/admin/users/${encodeURIComponent(userId)}/features`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
        body: JSON.stringify({ features: [] }),
      });
    }, createStatus.id);

    await page.getByRole('button', { name: /Account menu for/i }).click();
    await page.getByRole('menuitem', { name: 'Log out' }).click();
    await signIn(page, restrictedUser, restrictedPass);

    await expect(page.getByRole('heading', { name: 'No features enabled' })).toBeVisible();
    await page.getByRole('button', { name: /Account menu for/i }).click();
    await page.getByRole('menuitem', { name: 'Log out' }).click();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  } finally {
    await signIn(page).catch(() => undefined);
    await page.evaluate(async (userId) => {
      await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
    }, createStatus.id);
  }
});
