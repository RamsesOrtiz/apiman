import { test, expect } from '@playwright/test';
test('should-require-username-and-password-before-submit', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  let posts = 0;
  page.on('request', (request) => { if (request.url().includes('/api/auth/session') && request.method() === 'POST') posts++; });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
  await expect.poll(() => posts).toBe(0);
  await page.getByRole('textbox', { name: 'Username' }).fill('uiadmin');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
  await expect.poll(() => posts).toBe(0);
});
