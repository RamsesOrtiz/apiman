import { test, expect } from '@playwright/test';
import { signIn, ADMIN } from '../support.js';
test('should-sign-in-with-case-insensitive-username-and-enter-key', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Username' }).fill(ADMIN.username.toUpperCase());
  await page.getByRole('textbox', { name: 'Password' }).fill(ADMIN.password);
  await page.getByRole('textbox', { name: 'Password' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
  await expect(page.getByRole('button', { name: /uiadmin/i })).toBeVisible();
});
