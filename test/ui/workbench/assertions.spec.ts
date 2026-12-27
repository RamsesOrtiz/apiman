import { expect, test } from '../fixtures';

test('should-configure-declarative-assertions-and-surface-result-in-runner', async ({
  page,
  api,
  config,
  loginPage,
  runnerPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  const wsId = await api.defaultWorkspaceId();
  const saved = await api.createSavedRequest(wsId, {
    name: 'Health Assert',
    method: 'GET',
    url: config.healthUrl(),
    allowPrivateNetwork: true,
  });

  try {
    await page.reload();
    await page.getByRole('tab', { name: 'Saved' }).click();
    await page.getByRole('button', { name: /GET Health Assert/ }).click();

    await page.getByRole('button', { name: 'Assertions' }).click();
    const dialog = page.getByRole('dialog', { name: /Assertions/i });
    await expect(dialog).toBeVisible();

    // Save Assertions is disabled when no changes exist.
    const saveBtn = dialog.getByRole('button', { name: 'Save Assertions' });
    await expect(saveBtn).toBeDisabled();

    // Add status == 200 (PASS) and jsonPath $.nonexistent exists (FAIL).
    await dialog.getByRole('button', { name: 'Add rule' }).click();
    await expect(saveBtn).toBeEnabled();
    await dialog.getByRole('button', { name: 'Add rule' }).click();
    await dialog.getByLabel('Assertion 2 target').selectOption('jsonPath');
    await dialog.getByLabel('Assertion 2 property').fill('$.nonexistent');
    await dialog.getByLabel('Assertion 2 operator').selectOption('exists');
    await saveBtn.click();
    await expect(dialog.getByRole('status')).toContainText('Assertions saved.');
    await expect(saveBtn).toBeDisabled();
    await dialog.getByRole('button', { name: 'Close assertions dialog' }).click();

    // Run in Workbench -> assertion toggle starts collapsed, expands/collapses cleanly.
    await page.getByRole('button', { name: /Send/ }).click();
    const responseRegion = page.getByRole('region', { name: 'Response' });
    const assertToggle = responseRegion.getByRole('button', { name: '1/2 assert' });
    await expect(assertToggle).toBeVisible();
    await expect(assertToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(responseRegion.getByText(/PASS: status eq 200/)).toBeHidden();
    await assertToggle.click();
    await expect(assertToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(responseRegion.getByText(/PASS: status eq 200/)).toBeVisible();
    await expect(responseRegion.getByText(/FAIL: jsonPath\[\$\.nonexistent\] exists/)).toBeVisible();
    await assertToggle.click();
    await expect(assertToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(responseRegion.getByText(/PASS: status eq 200/)).toBeHidden();

    // Run in Runner -> HTTP 200 fails because 1/2 assertion failed.
    await runnerPage.openView('Runner');
    await runnerPage.refreshButton.click();
    await runnerPage.requestCheckbox('Health Assert').check();
    await runnerPage.runButton.click();
    await expect(runnerPage.resultsRegion.getByText('1 failed')).toBeVisible();
    await expect(runnerPage.resultsRegion.getByText('1/2 assert')).toBeVisible();

    await runnerPage.resultRowButton(/Health Assert/i).click();
    await expect(runnerPage.resultsRegion.getByText(/PASS: status eq 200/)).toBeVisible();
    await expect(runnerPage.resultsRegion.getByRole('paragraph').filter({ hasText: /FAIL: jsonPath\[\$\.nonexistent\] exists/ })).toBeVisible();
  } finally {
    await api.deleteSavedRequest(saved.id);
  }
});
