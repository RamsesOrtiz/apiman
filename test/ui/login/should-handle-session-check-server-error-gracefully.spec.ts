import { expect, test } from '../fixtures';

test('should-handle-session-check-server-error-gracefully', async ({ page, loginPage }) => {
  await page.route('**/api/auth/session', async (route) => {
    if (route.request().method() === 'GET') await route.fulfill({ status: 500, json: { error: 'failed' } });
    else await route.continue();
  });
  await page.goto('/');
  await expect(page.getByText('Checking sign-in session…')).toHaveCount(0);
  await expect(loginPage.heading).toBeVisible();
});
