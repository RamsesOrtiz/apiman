import { expect, test } from '../fixtures';

test('should-clear-previous-error-on-new-attempt', async ({ page, config, loginPage }) => {
  await loginPage.goto();
  await loginPage.fillCredentials(config.admin.username, 'wrong-password');
  await loginPage.submit();
  await expect(loginPage.errorAlert).toBeVisible();
  await loginPage.passwordInput.fill(config.admin.password);
  await loginPage.submit();
  await expect(loginPage.errorAlert).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
});
