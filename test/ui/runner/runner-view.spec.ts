import { expect, test } from '../fixtures';

test('should-manage-runner-queue-missing-vars-execution-reset-and-export', async ({
  page,
  api,
  config,
  loginPage,
  runnerPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  // Switch to Runner with no saved requests -> empty state disables Run.
  await runnerPage.openView('Runner');
  await expect(
    page.getByRole('region', { name: 'Collections and run queue' }).getByText('No saved collections or requests'),
  ).toBeVisible();
  await expect(runnerPage.runButton).toBeDisabled();

  const wsId = await api.defaultWorkspaceId();
  const col = await api.createCollection(wsId, 'Smoke Suite');
  const r1 = await api.createSavedRequest(wsId, {
    name: 'Health Check',
    method: 'GET',
    url: config.healthUrl(),
    allowPrivateNetwork: true,
    collectionId: col.id,
  });
  const r2 = await api.createSavedRequest(wsId, {
    name: 'Needs Var',
    method: 'GET',
    url: '{{missingHost}}/ping',
    allowPrivateNetwork: true,
    collectionId: col.id,
  });

  try {
    await runnerPage.refreshButton.click();

    await expect(page.getByText(`Selected: 0 / ${config.maxRunnerRequests} max`)).toBeVisible();
    await expect(runnerPage.stopOnErrorCheckbox).toBeChecked();

    await runnerPage.collectionCheckbox('Smoke Suite').check();
    await expect(page.getByText('Run blocked — missing environment variables:')).toBeVisible();
    await expect(runnerPage.runButton).toBeDisabled();

    await runnerPage.requestCheckbox('Needs Var').uncheck();
    await expect(page.getByText('Run blocked — missing environment variables:')).toBeHidden();
    await expect(runnerPage.runButton).toBeEnabled();

    await runnerPage.duplicateQueueButton('Health Check').click();
    await expect(page.getByText(`Selected: 2 / ${config.maxRunnerRequests} max`)).toBeVisible();

    await runnerPage.iterationsInput.fill('2');
    await runnerPage.delayInput.fill('50');
    await expect(page.getByText(/Total runs: 4 \//)).toBeVisible();

    await runnerPage.runButton.click();
    await expect(page.getByText('4 passed')).toBeVisible();
    await expect(runnerPage.resultsRegion.getByText(/Total: \d+/)).toBeVisible();
    await expect(runnerPage.resultsRegion.getByText('Iter 1').first()).toBeVisible();
    await expect(runnerPage.resultsRegion.getByText('Iter 2').first()).toBeVisible();
    const firstRow = runnerPage.resultRowButton(/Health Check/i);
    await expect(firstRow).toHaveAttribute('aria-expanded', 'false');
    await firstRow.click();
    await expect(firstRow).toHaveAttribute('aria-expanded', 'true');

    await runnerPage.exportJsonButton.click();
    await expect(runnerPage.exportDialog.getByRole('note')).toContainText('may contain tokens');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      runnerPage.exportDialog.getByRole('button', { name: 'Export JSON' }).click(),
    ]);
    const filePath = await download.path();
    expect(filePath).toBeTruthy();

    await runnerPage.resetButton.click();
    await expect(page.getByText(`Selected: 0 / ${config.maxRunnerRequests} max`)).toBeVisible();
    await expect(runnerPage.iterationsInput).toHaveValue('1');
    await expect(runnerPage.delayInput).toHaveValue('0');
    await expect(page.getByText('No run results yet')).toBeVisible();
  } finally {
    await api.deleteSavedRequest(r1.id);
    await api.deleteSavedRequest(r2.id);
    await api.deleteCollection(col.id);
  }
});
