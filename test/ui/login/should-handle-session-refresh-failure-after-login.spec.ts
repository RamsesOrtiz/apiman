import { expect, test } from '../fixtures';

test('should-handle-session-refresh-failure-after-login', async ({ page, config, loginPage }) => {
  await page.route('**/api/auth/session', async (route) => {
    if (route.request().method() === 'POST') await route.fulfill({ json: { authenticated: true } });
    else await route.fulfill({ json: { authenticated: false } });
  });
  await loginPage.goto();
  await loginPage.fillCredentials(config.admin.username, config.admin.password);
  await loginPage.submit();
  await expect(loginPage.errorAlert).toContainText('Sign-in succeeded, but the session could not be refreshed. Please try again.');
  await expect(loginPage.heading).toBeVisible();
});
