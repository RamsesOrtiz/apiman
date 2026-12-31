import { expect, test } from '../fixtures';

test('should-render-workbench-and-header-cleanly-on-360x640', async ({
  page,
  loginPage,
  webTokenPage,
  workerAdmin,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await expect(page.getByRole('group', { name: 'Workbench view' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Response', exact: true })).toBeVisible();
  // Narrow viewport (< 1024px) keeps the drawer toggle button.
  await expect(page.getByRole('button', { name: /Show request sidebar/i })).toBeVisible();

  const workbenchOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(workbenchOverflow).toBe(false);

  // Desktop viewport (>= 1024px) hides the toggle button and locks the resizable sidebar open.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('button', { name: /Hide request sidebar|Show request sidebar/i })).toHaveCount(0);
  await expect(page.locator('#history-rail')).toBeVisible();
  await expect(page.getByRole('separator', { name: 'Resize request sidebar' })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 640 });

  await webTokenPage.openView('Web Token');
  const jwtOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(jwtOverflow).toBe(false);
});
