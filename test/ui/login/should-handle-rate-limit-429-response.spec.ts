import { test, expect } from '@playwright/test';
test('should-handle-rate-limit-429-response', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.route('**/api/auth/session', async (route) => {
    if (route.request().method() === 'POST') await route.fulfill({ status: 429, json: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } });
    else await route.continue();
  });
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Username' }).fill('uiadmin');
  await page.getByRole('textbox', { name: 'Password' }).fill('well-formed-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Too many sign-in attempts. Try again in 15 minutes.');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Username' }).fill(' UIADMIN ');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Username' }).fill('otheruser');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
});
