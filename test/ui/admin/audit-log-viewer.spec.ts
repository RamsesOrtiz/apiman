import { expect, test } from '@playwright/test';
import { createUser, openAccountMenu, openLogin, signIn } from '../support';

test('should-view-and-filter-audit-log-as-admin-and-hide-from-regular-user', async ({ page }, testInfo) => {
  // 1. Regular user does not see Audit log menu item.
  const regular = await createUser(page, testInfo);
  await openLogin(page);
  await page.getByRole('textbox', { name: 'Username' }).fill(regular.username);
  await page.getByRole('textbox', { name: 'Password' }).fill(regular.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: /UI Regular/i })).toBeVisible();
  await openAccountMenu(page);
  await expect(page.getByRole('menuitem', { name: 'Audit log' })).toBeHidden();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();

  // 2. Admin sees Audit log menu item, opens dialog, filters by action, refreshes, and closes with Escape.
  await signIn(page);
  await openAccountMenu(page);
  const auditItem = page.getByRole('menuitem', { name: 'Audit log' });
  await expect(auditItem).toBeVisible();
  await auditItem.click();

  const dialog = page.getByRole('dialog', { name: 'Audit log' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Read-only')).toBeVisible();
  await expect(dialog.getByRole('cell', { name: 'user.created' }).first()).toBeVisible();

  await dialog.getByRole('combobox', { name: 'Filter by action' }).selectOption('user.created');
  await expect(dialog.getByRole('cell', { name: 'user.created' }).first()).toBeVisible();
  await expect(dialog.getByRole('cell', { name: regular.username }).first()).toBeVisible();

  await dialog.getByRole('button', { name: 'Refresh' }).click();
  await expect(dialog.getByRole('cell', { name: regular.username }).first()).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
