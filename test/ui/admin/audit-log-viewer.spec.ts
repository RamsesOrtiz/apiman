import { expect, test } from '../fixtures';

test('should-view-and-filter-audit-log-as-admin-and-hide-from-regular-user', async ({
  page,
  api,
  loginPage,
  workerAdmin,
}, testInfo) => {
  const regular = await api.createUser({
    username: `ui-${testInfo.workerIndex}-${Date.now()}-aud`,
    displayName: 'UI Regular',
  });
  await loginPage.goto();
  await loginPage.signInAs(regular.username, regular.password, /UI Regular/i);
  await loginPage.openAccountMenu();
  await expect(page.getByRole('menuitem', { name: 'Audit log' })).toBeHidden();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(loginPage.heading).toBeVisible();

  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  await loginPage.openAccountMenu();
  const auditItem = page.getByRole('menuitem', { name: 'Audit log' });
  await expect(auditItem).toBeVisible();
  await auditItem.click();

  const dialog = loginPage.dialog('Audit log');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Read-only')).toBeVisible();
  await expect(dialog.getByRole('cell', { name: 'user.created' }).first()).toBeVisible();

  await dialog.getByRole('combobox', { name: 'Filter by action' }).selectOption('user.created');
  await expect(dialog.getByRole('cell', { name: 'user.created' }).first()).toBeVisible();
  await expect(dialog.getByRole('cell', { name: regular.username }).first()).toBeVisible();

  await dialog.getByRole('button', { name: 'Refresh' }).click();
  await expect(dialog.getByRole('cell', { name: regular.username }).first()).toBeVisible();

  await loginPage.pressEscape();
  await expect(dialog).toBeHidden();
});
