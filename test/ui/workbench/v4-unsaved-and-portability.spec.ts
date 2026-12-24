import { readFileSync } from 'node:fs';
import { expect, test } from '../fixtures';

test('should-guard-unsaved-changes-duplicate-request-export-collections-and-duplicate-env', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  environmentsDialog,
  collectionsTransferModal,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  // 1. Unsaved-changes guard when clicking New with a dirty request.
  const origUrl = config.mockUrl('/unsaved-check');
  const origHost = new URL(origUrl).host;
  await workbenchPage.urlInput.fill(origUrl);
  await workbenchPage.saveButton.click();
  await expect(workbenchPage.updateButton).toBeDisabled();

  await workbenchPage.urlInput.fill(config.mockUrl('/unsaved-check-dirty'));
  await workbenchPage.newRequestButton.click();
  const discardModal = workbenchPage.alertDialog('Discard unsaved changes?');
  await expect(discardModal).toBeVisible();
  await discardModal.getByRole('button', { name: 'Cancel' }).click();
  await expect(workbenchPage.urlInput).toHaveValue(config.mockUrl('/unsaved-check-dirty'));

  // 2. Duplicate saved request button in SavedPanel.
  const savedName = `GET ${origHost}/unsaved-check`;
  await page.getByRole('button', { name: `Duplicate saved request ${savedName}` }).click();
  await expect(page.getByText(`${savedName} (copy)`, { exact: true })).toBeVisible();

  // 3. Export collections modal (redacted by default).
  await page.getByRole('button', { name: 'Export or import collections' }).click();
  await expect(collectionsTransferModal.root).toBeVisible();
  await expect(collectionsTransferModal.redactCheckbox).toBeChecked();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    collectionsTransferModal.exportButton.click(),
  ]);
  const exportedPath = await download.path();
  const exported = JSON.parse(readFileSync(exportedPath!, 'utf8')) as { redacted: boolean; requests: unknown[] };
  expect(exported.redacted).toBe(true);
  expect(exported.requests.length).toBeGreaterThanOrEqual(2);
  await workbenchPage.pressEscape();
  await expect(collectionsTransferModal.root).toBeHidden();

  // 4. Duplicate environment clears secret values.
  await workbenchPage.manageEnvironmentsButton.click();
  await expect(environmentsDialog.root).toBeVisible();
  const envName = `DupEnv-${Date.now()}`;
  await environmentsDialog.create(envName);
  await expect(environmentsDialog.root.getByRole('heading', { name: envName })).toBeVisible();
  await environmentsDialog.addVariableButton.click();
  await environmentsDialog.root.getByLabel('Variable 1 key').fill('API_SECRET');
  await environmentsDialog.root.getByLabel('Variable 1 value').fill('super-secret-value');
  await environmentsDialog.root.getByLabel('Secret', { exact: true }).check();
  await environmentsDialog.saveVariablesButton.click();
  await expect(environmentsDialog.root.getByRole('status')).toContainText('Variables saved.');

  await environmentsDialog.duplicateButton(envName).click();
  await expect(environmentsDialog.root.getByRole('status')).toContainText('Secret values were cleared');
  await expect(environmentsDialog.root.getByLabel('Variable 1 value')).toHaveValue('');

  // Clean up both environments and saved requests.
  for (const name of [`${envName} (copy)`, envName]) {
    await environmentsDialog.deleteButton(name).click();
    await workbenchPage.alertDialog('Delete environment?').getByRole('button', { name: 'Delete environment' }).click();
  }
  await environmentsDialog.root.getByRole('button', { name: 'Close environments' }).click();
  await expect(environmentsDialog.root).toBeHidden();

  for (const name of [`${savedName} (copy)`, savedName]) {
    await page.getByRole('button', { name: `Delete saved request ${name}`, exact: true }).click();
    await workbenchPage.alertDialog('Delete saved request?').getByRole('button', { name: 'Delete request' }).click();
  }
});
