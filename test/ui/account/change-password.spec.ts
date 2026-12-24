import { expect, test } from '../fixtures';

test('should-validate-and-change-password-from-account-menu', async ({ api, loginPage, changePasswordDialog }, testInfo) => {
  const username = `ui-${testInfo.workerIndex}-${Date.now()}-pw`;
  const user = await api.createUser({ username, displayName: 'UI Regular' });

  await loginPage.goto();
  await loginPage.signInAs(user.username, user.password, /UI Regular/i);

  await loginPage.openMenuItem('Change password');
  await expect(changePasswordDialog.root).toBeVisible();

  // Mismatched confirmation shows inline error.
  await changePasswordDialog.submit(user.password, 'new-valid-password-999', 'different-password-999');
  await expect(changePasswordDialog.root.getByRole('alert')).toContainText('do not match');

  // Wrong current password -> 401 inline error.
  await changePasswordDialog.submit('wrong-current-password', 'new-valid-password-999');
  await expect(changePasswordDialog.root.getByRole('alert')).toContainText('incorrect');

  // Valid change succeeds and clears password fields.
  await changePasswordDialog.submit(user.password, 'new-valid-password-999');
  await expect(changePasswordDialog.root.getByRole('status')).toContainText('Password updated');
  await expect(changePasswordDialog.currentPasswordInput).toHaveValue('');
  await expect(changePasswordDialog.newPasswordInput).toHaveValue('');
  await expect(changePasswordDialog.confirmPasswordInput).toHaveValue('');
});
