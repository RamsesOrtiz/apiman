import { expect, test } from '@playwright/test';
import { openLogin, signIn } from '../support';

test('should-render-workbench-and-header-cleanly-on-360x640', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openLogin(page);
  await signIn(page);

  // Workbench Request/Response switcher is visible on mobile.
  await expect(page.getByRole('group', { name: 'Workbench view' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Response', exact: true })).toBeVisible();

  // Zero horizontal document overflow on workbench.
  const workbenchOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(workbenchOverflow).toBe(false);

  // Switch to Web Token view and verify zero horizontal document overflow.
  await page.getByRole('navigation', { name: 'Workspace view' }).getByRole('button', { name: 'Web Token' }).click();
  const jwtOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(jwtOverflow).toBe(false);
});
