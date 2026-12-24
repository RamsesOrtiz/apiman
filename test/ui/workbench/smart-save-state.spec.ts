import { expect, test } from '../fixtures';

test('should-manage-smart-save-and-update-button-states', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const checkUrl = config.mockUrl('/smart-save-check');
  const checkHost = new URL(checkUrl).host;

  await expect(workbenchPage.saveButton).toBeDisabled();

  await workbenchPage.urlInput.fill(checkUrl);
  await expect(workbenchPage.saveButton).toBeEnabled();

  await workbenchPage.urlInput.fill('');
  await expect(workbenchPage.saveButton).toBeDisabled();

  await workbenchPage.urlInput.fill(checkUrl);
  await workbenchPage.saveButton.click();
  await expect(workbenchPage.updateButton).toBeDisabled();

  await workbenchPage.urlInput.fill(config.mockUrl('/smart-save-check-v2'));
  await expect(workbenchPage.updateButton).toBeEnabled();
  await expect(page.getByLabel('Unsaved changes')).toBeVisible();

  await workbenchPage.urlInput.fill(checkUrl);
  await expect(workbenchPage.updateButton).toBeDisabled();
  await expect(page.getByLabel('Unsaved changes')).toBeHidden();

  await page.getByRole('button', { name: new RegExp(`Delete saved request GET ${checkHost.replace(/\./g, '\\.')}/smart-save-check`, 'i') }).click();
  await workbenchPage.alertDialog('Delete saved request?').getByRole('button', { name: 'Delete request' }).click();
});
