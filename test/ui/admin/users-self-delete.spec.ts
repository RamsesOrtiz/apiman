import { expect, test } from '@playwright/test';
import { createUser, getWorkerAdmin, openAccountMenu, openLogin, signIn } from '../support';

test('should-block-admin-self-delete-and-keep-users-dialog-open-on-nested-escape', async ({ page }, testInfo) => {
  const workerAdmin = await getWorkerAdmin(page);
  const other = await createUser(page, testInfo);
  await openLogin(page);
  await signIn(page);
  await openAccountMenu(page);
  await page.getByRole('menuitem', { name: 'Users' }).click();

  const usersDialog = page.getByRole('dialog', { name: 'Users' });
  await expect(usersDialog).toBeVisible();

  // Signed-in admin row has 'You' badge and all self-management buttons are blocked.
  const selfRow = usersDialog.locator('li').filter({ hasText: new RegExp(`@${workerAdmin.username}(?:You|\\s|$)`) }).first();
  await expect(selfRow.getByText('You', { exact: true })).toBeVisible();
  for (const label of ['Disable', 'Reset password', 'Make user', 'Delete']) {
    const btn = selfRow.getByRole('button', { name: new RegExp(label, 'i') });
    await expect(btn).toHaveAttribute('aria-disabled', 'true');
  }
  await selfRow.getByRole('button', { name: /Reset password/i }).click({ force: true });
  await expect(selfRow.getByPlaceholder('New password')).toBeHidden();
  await selfRow.getByRole('button', { name: /Delete/i }).click({ force: true });
  await expect(page.getByRole('alertdialog', { name: 'Delete user?' })).toBeHidden();

  // Escape inside nested delete confirm for another user closes ONLY the confirm modal.
  const otherRow = usersDialog.locator('li', { hasText: `@${other.username}` });
  await otherRow.getByRole('button', { name: 'Delete' }).click();
  const confirmModal = page.getByRole('alertdialog', { name: 'Delete user?' });
  await expect(confirmModal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirmModal).toBeHidden();
  await expect(usersDialog).toBeVisible();

  // Actually delete the temporary test user to leave DB clean.
  await otherRow.getByRole('button', { name: 'Delete' }).click();
  await confirmModal.getByRole('button', { name: 'Delete user' }).click();
  await expect(otherRow).toBeHidden();
});
