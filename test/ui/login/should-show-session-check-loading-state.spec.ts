import { expect, test } from '../fixtures';

test('should-show-session-check-loading-state', async ({ page, loginPage }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/auth/session', async (route) => {
    if (route.request().method() === 'GET') {
      await pending;
      await route.fulfill({ json: { authenticated: false } });
    } else {
      await route.continue();
    }
  });
  await page.goto('/');
  await expect(page.getByText('Checking sign-in session…')).toBeVisible();
  release();
  await expect(loginPage.heading).toBeVisible();
});
