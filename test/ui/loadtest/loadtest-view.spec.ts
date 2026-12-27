import { expect, test } from '../fixtures';

test('should-show-empty-graph-block-mocks-stream-loadtest-and-fit-mobile', async ({
  page,
  api,
  config,
  loginPage,
  loadTestPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  await loadTestPage.openView('Load Test');
  await expect(page.getByText('Start a load test to see live requests/sec and latency')).toBeVisible();
  await expect(loadTestPage.startButton).toBeDisabled();

  const wsId = await api.defaultWorkspaceId();
  const col = await api.createCollection(wsId, 'Load Test Suite');
  const rHealth = await api.createSavedRequest(wsId, {
    name: 'LT Health',
    method: 'GET',
    url: config.healthUrl(),
    allowPrivateNetwork: true,
    collectionId: col.id,
  });
  const rMock = await api.createSavedRequest(wsId, {
    name: 'LT Blocked Mock',
    method: 'GET',
    url: `${config.apiUrl}/api/mock/demo/get/sample`,
    allowPrivateNetwork: true,
    collectionId: col.id,
  });

  try {
    await loadTestPage.refreshButton.click();

    // Queueing a mock request shows blocking message and disables Start.
    await loadTestPage.requestCheckbox('LT Blocked Mock').check();
    await expect(page.getByText(/Load Test blocked — API Mock endpoints are not allowed/i)).toBeVisible();
    await expect(loadTestPage.startButton).toBeDisabled();

    // Removing the mock request clears the block.
    await loadTestPage.requestCheckbox('LT Blocked Mock').uncheck();
    await expect(page.getByText(/API Mock endpoints are not allowed/i)).toBeHidden();

    // Queueing a real endpoint enables Start and streams telemetry.
    await loadTestPage.requestCheckbox('LT Health').check();
    await expect(loadTestPage.startButton).toBeEnabled();
    await loadTestPage.vusInput.fill('2');
    await loadTestPage.durationInput.fill('2');
    await loadTestPage.delayInput.fill('100');

    await loadTestPage.startButton.click();
    await expect(loadTestPage.telemetryRegion.getByText(/Run Summary \(completed\)/)).toBeVisible({ timeout: 10_000 });
    await expect(loadTestPage.telemetryRegion.getByRole('img')).toBeVisible();

    // Mobile 360x640 check.
    await page.setViewportSize({ width: 360, height: 640 });
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
  } finally {
    await api.deleteSavedRequest(rHealth.id);
    await api.deleteSavedRequest(rMock.id);
    await api.deleteCollection(col.id);
  }
});
