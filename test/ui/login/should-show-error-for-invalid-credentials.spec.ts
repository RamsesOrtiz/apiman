import { expect, test } from '../fixtures';

test('should-show-error-for-invalid-credentials', async ({ page, config, loginPage }) => {
  await loginPage.goto();
  await loginPage.fillCredentials(config.admin.username, 'incorrect-password');
  await loginPage.submit();
  await expect(loginPage.errorAlert).toContainText('Invalid username or password.');
  await expect(loginPage.signInButton).toBeEnabled();
  await expect(loginPage.heading).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send' })).toHaveCount(0);
});
