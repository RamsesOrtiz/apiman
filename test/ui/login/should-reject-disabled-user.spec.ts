import { test, expect } from '@playwright/test';
import { createUser, openLogin } from '../support.js';
test('should-reject-disabled-user', async ({ page }, testInfo) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  const user = await createUser(page, testInfo, { disabled: true });
  await openLogin(page);
  await page.getByRole('textbox', { name: 'Username' }).fill(user.username);
  await page.getByRole('textbox', { name: 'Password' }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid username or password.');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
});
