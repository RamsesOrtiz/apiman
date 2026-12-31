import { expect, test } from '../fixtures';

test('should-filter-users-and-show-confirmation-after-admin-password-reset', async ({
  api,
  page,
  loginPage,
  usersDialog,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const targetUser = `rst${Date.now()}`;
  const created = await api.createUser({ username: targetUser, displayName: 'Reset Target' });
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  try {
    await loginPage.openMenuItem('Users');
    await expect(usersDialog.root).toBeVisible();

    await usersDialog.openFilter('no-such-user-xyz');
    await expect(usersDialog.root.getByText(/No users match/i)).toBeVisible();

    await usersDialog.filterInput.fill(targetUser);
    await expect(usersDialog.userRow(targetUser)).toHaveCount(1);

    await usersDialog.resetPassword(targetUser, 'new-reset-password-456');
    await expect(usersDialog.root.getByRole('status')).toContainText(`Password reset for @${targetUser}`);

    // Password Generator modal opens from Users header, regenerates, and closes on Escape.
    await usersDialog.root.getByRole('button', { name: 'Generate password' }).click();
    const genDialog = page.getByRole('dialog', { name: 'Password Generator' });
    await expect(genDialog).toBeVisible();
    const firstPwd = (await genDialog.getByTestId('generated-password').textContent()) ?? '';
    expect(firstPwd.length).toBeGreaterThanOrEqual(12);
    await genDialog.getByRole('button', { name: 'Regenerate' }).click();
    const secondPwd = (await genDialog.getByTestId('generated-password').textContent()) ?? '';
    expect(secondPwd).not.toBe(firstPwd);
    await page.keyboard.press('Escape');
    await expect(genDialog).toBeHidden();
  } finally {
    await api.deleteUser(created.id);
  }
});
