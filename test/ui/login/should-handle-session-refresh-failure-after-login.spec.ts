import { test, expect } from '@playwright/test';
test('should-handle-session-refresh-failure-after-login', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  let checks = 0;
  await page.route('**/api/auth/session', async (route) => {
    if (route.request().method() === 'POST') await route.fulfill({ json: { authenticated: true } });
    else if (++checks === 1) await route.fulfill({ json: { authenticated: false } });
    else await route.fulfill({ json: { authenticated: false } });
  });
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Username' }).fill('uiadmin');
  await page.getByRole('textbox', { name: 'Password' }).fill('ui-admin-password-123');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Sign-in succeeded, but the session could not be refreshed. Please try again.');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
});
