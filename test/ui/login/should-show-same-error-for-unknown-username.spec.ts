import { test, expect } from '@playwright/test';
test('should-show-same-error-for-unknown-username', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Username' }).fill('missing-ui-user');
  await page.getByRole('textbox', { name: 'Password' }).fill('anything-here');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid username or password.');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
});
