import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-filter-users-and-show-confirmation-after-admin-password-reset', async ({ page }) => {
  await openLogin(page);
  await signIn(page);

  const stamp = Date.now();
  const targetUser = `rst${stamp}`;
  const created = await page.evaluate(async (username) => {
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
      body: JSON.stringify({ username, displayName: 'Reset Target', password: 'initial-password-123', role: 'user' }),
    });
    return { status: res.status, id: ((await res.json()) as { id?: string }).id ?? '' };
  }, targetUser);
  expect(created.status).toBe(201);

  try {
    await page.getByRole('button', { name: /Account menu for/i }).click();
    await page.getByRole('menuitem', { name: 'Users' }).click();

    const dialog = page.getByRole('dialog', { name: 'Users' });
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Filter' }).click();
    const filterInput = dialog.getByRole('searchbox', { name: 'Filter users' });
    await filterInput.fill('no-such-user-xyz');
    await expect(dialog.getByText(/No users match/i)).toBeVisible();

    await filterInput.fill(targetUser);
    const userRow = dialog.locator('li', { hasText: targetUser });
    await expect(userRow).toHaveCount(1);

    await userRow.getByRole('button', { name: 'Reset password' }).click();
    await userRow.getByLabel(`New password for ${targetUser}`).fill('new-reset-password-456');
    await userRow.getByRole('button', { name: 'Reset', exact: true }).click();

    await expect(dialog.getByRole('status')).toContainText(`Password reset for @${targetUser}`);
  } finally {
    await page.evaluate(async (userId) => {
      await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
    }, created.id);
  }
});
