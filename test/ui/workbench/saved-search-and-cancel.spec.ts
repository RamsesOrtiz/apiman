import { expect, test } from '../fixtures';

test('should-filter-saved-requests-and-cancel-inflight-request', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const filterUrl = config.mockUrl('/unique-alpha-filter');
  const filterHost = new URL(filterUrl).host;
  await workbenchPage.urlInput.fill(filterUrl);
  await workbenchPage.saveButton.click();
  await expect(workbenchPage.savedTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText(`GET ${filterHost}/unique-alpha-filter`, { exact: true })).toBeVisible();

  await workbenchPage.filterSavedInput.fill('nomatch-xyz');
  await expect(page.getByText('No matching saved requests')).toBeVisible();
  await workbenchPage.filterSavedInput.fill('alpha-filter');
  await expect(page.getByText(`GET ${filterHost}/unique-alpha-filter`, { exact: true })).toBeVisible();
  await workbenchPage.filterSavedInput.fill('');

  await page.getByRole('button', { name: /Delete saved request/i }).first().click();
  const confirmDialog = workbenchPage.alertDialog('Delete saved request?');
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: 'Delete request' }).click();

  await page.route('**/api/execute', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    await route.fulfill({ status: 200, json: { status: 200, statusText: 'OK', timeMs: 10000, sizeBytes: 2, headers: {}, body: '{}' } });
  });

  await workbenchPage.sendUrl(config.mockUrl('/slow'));
  await expect(workbenchPage.cancelButton).toBeVisible();
  await workbenchPage.cancelButton.click();

  await expect(page.getByRole('alert')).toContainText('Request cancelled.');
  await expect(workbenchPage.sendButton).toBeVisible();
});
