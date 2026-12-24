import { expect, test } from '../fixtures';

test('should-sign-in-with-case-insensitive-username-and-enter-key', async ({ page, config, loginPage, workbenchPage }) => {
  await loginPage.goto();
  await loginPage.fillCredentials(config.admin.username.toUpperCase(), config.admin.password);
  await loginPage.passwordInput.press('Enter');
  await expect(workbenchPage.sendButton).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(config.admin.username, 'i') })).toBeVisible();
});
