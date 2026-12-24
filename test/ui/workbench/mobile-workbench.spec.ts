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

  const workbenchOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(workbenchOverflow).toBe(false);

  await webTokenPage.openView('Web Token');
  const jwtOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(jwtOverflow).toBe(false);
});
