import { expect, test } from '../fixtures';

test('should-handle-rate-limit-429-response', async ({ page, config, loginPage }) => {
  await page.route('**/api/auth/session', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ status: 429, json: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } });
    } else {
      await route.continue();
    }
  });
  await loginPage.goto();
  await loginPage.fillCredentials(config.admin.username, 'well-formed-password');
  await loginPage.submit();
  await expect(loginPage.errorAlert).toContainText('Too many sign-in attempts. Try again in 15 minutes.');
  await expect(loginPage.signInButton).toBeDisabled();
  await loginPage.usernameInput.fill(` ${config.admin.username.toUpperCase()} `);
  await expect(loginPage.signInButton).toBeDisabled();
  await loginPage.usernameInput.fill('otheruser');
  await expect(loginPage.signInButton).toBeEnabled();
});
