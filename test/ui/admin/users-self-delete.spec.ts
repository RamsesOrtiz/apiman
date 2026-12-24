import { expect, test } from '../fixtures';

test('should-block-admin-self-delete-and-keep-users-dialog-open-on-nested-escape', async ({
  page,
  api,
  loginPage,
  usersDialog,
  workerAdmin,
}, testInfo) => {
  const other = await api.createUser({
    username: `ui-${testInfo.workerIndex}-${Date.now()}-sd`,
    displayName: 'UI Regular',
  });
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  await loginPage.openMenuItem('Users');
  await expect(usersDialog.root).toBeVisible();

  const selfRow = usersDialog.root.locator('li').filter({ hasText: new RegExp(`@${workerAdmin.username}(?:You|\\s|$)`) }).first();
  await expect(selfRow.getByText('You', { exact: true })).toBeVisible();
  for (const label of ['Disable', 'Reset password', 'Make user', 'Delete']) {
    const btn = selfRow.getByRole('button', { name: new RegExp(label, 'i') });
    await expect(btn).toHaveAttribute('aria-disabled', 'true');
  }
  await selfRow.getByRole('button', { name: /Reset password/i }).click({ force: true });
  await expect(selfRow.getByPlaceholder('New password')).toBeHidden();
  await selfRow.getByRole('button', { name: /Delete/i }).click({ force: true });
  await expect(loginPage.alertDialog('Delete user?')).toBeHidden();

  const otherRow = usersDialog.userRow(`@${other.username}`);
  await otherRow.getByRole('button', { name: 'Delete' }).click();
  const confirmModal = loginPage.alertDialog('Delete user?');
  await expect(confirmModal).toBeVisible();
  await loginPage.pressEscape();
  await expect(confirmModal).toBeHidden();
  await expect(usersDialog.root).toBeVisible();

  await otherRow.getByRole('button', { name: 'Delete' }).click();
  await confirmModal.getByRole('button', { name: 'Delete user' }).click();
  await expect(otherRow).toBeHidden();
});
