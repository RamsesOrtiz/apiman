import { test, expect } from '@playwright/test';
import { signIn, openAccountMenu } from '../support.js';
test('should-sign-in-with-valid-admin-credentials', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.goto('/');
  await signIn(page);
  await expect(page.getByRole('button', { name: 'Send' })).toBeVisible();
  await openAccountMenu(page);
  await expect(page.getByText('Signed in as')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Users' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible();
});
