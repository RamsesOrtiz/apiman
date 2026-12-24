import { expect, test } from '../fixtures';

test('should-support-find-replace-wrap-and-raw-toggle-across-editors', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  comparePage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  // Disabled Params row has properly separated kv-disabled class.
  await page.getByRole('button', { name: 'Add parameter' }).click();
  await page.getByRole('checkbox', { name: /Enable parameter 1/i }).uncheck();
  await expect(page.locator('li.kv-row.kv-disabled')).toHaveCount(1);

  // Request Body: Find, Replace, and Wrap buttons.
  await workbenchPage.setBody('{"greeting":"hello"}');
  await workbenchPage.bodyFindButton.click();
  await expect(workbenchPage.bodySearchPanel).toBeVisible();
  await workbenchPage.bodySearchPanel.locator('input[name="search"]').fill('hello');
  await workbenchPage.bodySearchPanel.locator('input[name="replace"]').fill('world');
  await workbenchPage.bodySearchPanel.getByRole('button', { name: 'replace all' }).click();
  await expect(workbenchPage.bodyEditor).toContainText('world');
  await workbenchPage.bodySearchPanel.locator('button[name="close"]').click();
  await expect(workbenchPage.bodySearchPanel).toBeHidden();

  await workbenchPage.bodyWrapButton.click();
  await expect(workbenchPage.bodyWrapButton).toHaveAttribute('aria-pressed', 'true');

  // Mock /api/execute and verify read-only Find (Replace hidden) + Raw/Pretty in ResponsePane.
  await page.route('**/api/execute', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 200,
        statusText: 'OK',
        timeMs: 12,
        sizeBytes: 19,
        headers: { 'content-type': 'application/json' },
        body: '{"alpha":"beta123"}',
      }),
    });
  });
  await workbenchPage.sendUrl(config.mockUrl('/v4-check'));

  await expect(workbenchPage.responseFindButton).toBeVisible();
  await workbenchPage.responseFindButton.click();
  await expect(workbenchPage.responseSearchPanel).toBeVisible();
  await expect(workbenchPage.responseSearchPanel.locator('input[name="replace"]')).toBeHidden();
  await workbenchPage.responseSearchPanel.locator('button[name="close"]').click();

  await workbenchPage.responseRawButton.click();
  await expect(workbenchPage.responsePrettyButton).toBeVisible();

  await comparePage.openView('Compare');
  await expect(comparePage.leftFindButton).toBeDisabled();
  await expect(comparePage.leftReplaceButton).toBeDisabled();
});
