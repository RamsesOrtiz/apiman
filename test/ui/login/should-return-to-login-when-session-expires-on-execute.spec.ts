import { test, expect } from '@playwright/test';
import { signIn } from '../support.js';
test('should-return-to-login-when-session-expires-on-execute', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.goto('/');
  await signIn(page);
  await page.route('**/api/execute', (route) => route.fulfill({ status: 401, json: { error: 'Login session expired. Please sign in again.' } }));
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
});
