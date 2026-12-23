import { test, expect } from '@playwright/test';
test('should-render-login-screen-when-unauthenticated', async ({ page }) => {
  // spec: test/plans/ui-login.plan.md; seed: test/ui/seed.spec.ts
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'APIman logo' })).toBeVisible();
  await expect(page.getByText('Private workspace')).toBeVisible();
  const username = page.getByRole('textbox', { name: 'Username' });
  await expect(username).toBeFocused();
  await expect(username).toHaveAttribute('placeholder', 'Proxy username');
  await expect(page.getByRole('textbox', { name: 'Password' })).toHaveAttribute('type', 'password');
  await expect(page.getByRole('textbox', { name: 'Password' })).toHaveAttribute('placeholder', 'Proxy password');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  await expect(page.getByText('Your sign-in uses a secure session cookie stored by the local server.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send' })).toHaveCount(0);
  await expect(page.getByPlaceholder('Enter URL or paste text')).toHaveCount(0);
  await expect(page.getByText('History', { exact: true })).toHaveCount(0);
});
