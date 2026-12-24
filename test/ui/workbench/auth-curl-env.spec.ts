import { expect, test } from '../fixtures';

test('should-configure-auth-import-curl-and-use-environments', async ({
  page,
  config,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const itemsUrl = config.mockApi('/items');
  await workbenchPage.importCurlButton.click();
  const curlDialog = workbenchPage.dialog('Import cURL');
  await expect(curlDialog).toBeVisible();
  await curlDialog.getByLabel(/Paste a cURL command/i).fill(
    `curl -X POST '${itemsUrl}' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer curl-token-123' \\\n  -d '{"hello":"world"}'`,
  );
  await curlDialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(curlDialog).toBeHidden();
  await expect(workbenchPage.urlInput).toHaveValue(itemsUrl);

  await workbenchPage.requestTab('Auth').click();
  await expect(page.getByRole('combobox', { name: 'Auth type' })).toHaveValue('bearer');
  await expect(page.getByLabel('Token', { exact: true })).toHaveValue('curl-token-123');

  await workbenchPage.manageEnvironmentsButton.click();
  const envDialog = workbenchPage.dialog('Environments');
  await expect(envDialog).toBeVisible();
  await envDialog.getByPlaceholder('New environment').fill('Local Dev');
  await envDialog.getByRole('button', { name: 'Create environment' }).click();
  await expect(envDialog.getByRole('heading', { name: 'Local Dev' })).toBeVisible();

  await envDialog.getByRole('button', { name: 'Set active' }).click();
  const saveVarsBtn = envDialog.getByRole('button', { name: 'Save variables' });
  await expect(saveVarsBtn).toBeDisabled();
  await envDialog.getByRole('button', { name: 'Add variable' }).click();
  await envDialog.getByLabel('Variable 1 key').fill('healthUrl');
  await envDialog.getByLabel('Variable 1 value').fill(config.healthUrl());
  await expect(saveVarsBtn).toBeEnabled();
  await saveVarsBtn.click();
  await expect(envDialog.getByRole('status')).toContainText('Variables saved.');
  await expect(saveVarsBtn).toBeDisabled();
  await workbenchPage.pressEscape();
  await expect(envDialog).toBeHidden();

  await workbenchPage.importCurlButton.click();
  await expect(curlDialog).toBeVisible();
  await curlDialog.getByLabel(/Paste a cURL command/i).fill(`curl '{{healthUrl}}'`);
  await curlDialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(curlDialog).toBeHidden();
  await expect(workbenchPage.urlInput).toHaveValue('{{healthUrl}}');

  await workbenchPage.privateNetworkSwitch.click();
  await workbenchPage.sendButton.click();
  await expect(page.getByText('200 OK')).toBeVisible();

  await workbenchPage.manageEnvironmentsButton.click();
  await envDialog.getByRole('button', { name: 'Delete environment Local Dev' }).click();
  const confirmDeleteDialog = workbenchPage.alertDialog('Delete environment?');
  await expect(confirmDeleteDialog).toBeVisible();
  await workbenchPage.pressEscape();
  await expect(confirmDeleteDialog).toBeHidden();
  await expect(envDialog).toBeVisible();

  await envDialog.getByRole('button', { name: 'Delete environment Local Dev' }).click();
  await confirmDeleteDialog.getByRole('button', { name: 'Delete environment' }).click();
  await expect(confirmDeleteDialog).toBeHidden();
  await workbenchPage.pressEscape();
  await expect(envDialog).toBeHidden();
});
