import { test, expect } from '@playwright/test';
import { signIn } from '../support.js';
test('should-persist-session-across-page-reload', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.goto('/');
  await signIn(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
  await expect(page.getByRole('button', { name: /uiadmin/i })).toBeVisible();
});
