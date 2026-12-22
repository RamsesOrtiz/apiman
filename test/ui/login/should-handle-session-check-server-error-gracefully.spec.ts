import { test, expect } from '@playwright/test';
test('should-handle-session-check-server-error-gracefully', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.route('**/api/auth/session', async (route) => {
    if (route.request().method() === 'GET') await route.fulfill({ status: 500, json: { error: 'failed' } });
    else await route.continue();
  });
  await page.goto('/');
  await expect(page.getByText('Checking sign-in session…')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
});
