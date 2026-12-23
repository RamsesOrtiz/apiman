import { expect, test } from '@playwright/test';
import { createUser, openAccountMenu, openLogin } from '../support';

test('should-validate-and-change-password-from-account-menu', async ({ page }, testInfo) => {
  const user = await createUser(page, testInfo);
  await openLogin(page);
  await page.getByRole('textbox', { name: 'Username' }).fill(user.username);
  await page.getByRole('textbox', { name: 'Password' }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: /UI Regular/i })).toBeVisible();

  await openAccountMenu(page);
  await page.getByRole('menuitem', { name: 'Change password' }).click();

  const dialog = page.getByRole('dialog', { name: 'Change password' });
  await expect(dialog).toBeVisible();

  // Mismatched confirmation shows inline error.
  await dialog.getByLabel('Current password').fill(user.password);
  await dialog.getByLabel('New password', { exact: true }).fill('new-valid-password-999');
  await dialog.getByLabel('Confirm new password').fill('different-password-999');
  await dialog.getByRole('button', { name: 'Update password' }).click();
  await expect(dialog.getByRole('alert')).toContainText('do not match');

  // Wrong current password -> 401 inline error.
  await dialog.getByLabel('Current password').fill('wrong-current-password');
  await dialog.getByLabel('Confirm new password').fill('new-valid-password-999');
  await dialog.getByRole('button', { name: 'Update password' }).click();
  await expect(dialog.getByRole('alert')).toContainText('incorrect');

  // Valid change succeeds and clears password fields.
  await dialog.getByLabel('Current password').fill(user.password);
  await dialog.getByRole('button', { name: 'Update password' }).click();
  await expect(dialog.getByRole('status')).toContainText('Password updated');
  await expect(dialog.getByLabel('Current password')).toHaveValue('');
  await expect(dialog.getByLabel('New password', { exact: true })).toHaveValue('');
  await expect(dialog.getByLabel('Confirm new password')).toHaveValue('');
});
