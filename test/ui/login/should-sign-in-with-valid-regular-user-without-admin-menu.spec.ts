import { test, expect } from '@playwright/test';
import { createUser, openLogin, openAccountMenu } from '../support.js';
test('should-sign-in-with-valid-regular-user-without-admin-menu', async ({ page }, testInfo) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  const user = await createUser(page, testInfo);
  await openLogin(page);
  await page.getByRole('textbox', { name: 'Username' }).fill(user.username);
  await page.getByRole('textbox', { name: 'Password' }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: /ui regular/i })).toBeVisible();
  await openAccountMenu(page);
  await expect(page.getByRole('menuitem', { name: 'Log out' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Users' })).toHaveCount(0);
});
