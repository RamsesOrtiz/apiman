import { test, expect } from '@playwright/test';

// The seed intentionally leaves the isolated app at the unauthenticated entry point.
test('seed: unauthenticated login screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();
});
